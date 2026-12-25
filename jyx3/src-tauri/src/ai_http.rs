use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::{Mutex, OnceLock};
use std::time::Duration;
use tauri::async_runtime::JoinHandle;
use tauri::State;

const DEFAULT_TIMEOUT_MS: u64 = 180_000;
const MIN_TIMEOUT_MS: u64 = 1_000;
const MAX_TIMEOUT_MS: u64 = 300_000;

#[derive(Default)]
pub struct AiHttpState {
    inflight: Mutex<HashMap<String, JoinHandle<()>>>,
}

impl AiHttpState {
    fn register(&self, request_id: String, handle: JoinHandle<()>) {
        if let Ok(mut map) = self.inflight.lock() {
            if let Some(prev) = map.insert(request_id, handle) {
                prev.abort();
            }
        }
    }

    fn take(&self, request_id: &str) -> Option<JoinHandle<()>> {
        self.inflight.lock().ok().and_then(|mut map| map.remove(request_id))
    }

    pub fn cancel(&self, request_id: &str) -> bool {
        if let Some(handle) = self.take(request_id) {
            handle.abort();
            return true;
        }
        false
    }
}

#[derive(Deserialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct AiHttpRequestPayload {
    pub request_id: Option<String>,
    pub method: String,
    pub url: String,
    #[serde(default)]
    pub headers: HashMap<String, String>,
    pub body: Option<String>,
    pub timeout_ms: Option<u64>,
}

#[derive(Serialize, Debug, Clone)]
#[serde(rename_all = "camelCase")]
pub struct AiHttpResponsePayload {
    pub status: u16,
    pub ok: bool,
    pub headers: HashMap<String, String>,
    pub body: String,
}

pub fn validate_ai_http_request(
    method: &str,
    url: &str,
) -> Result<(reqwest::Method, reqwest::Url), String> {
    let parsed_method = match method.trim().to_ascii_uppercase().as_str() {
        "GET" => reqwest::Method::GET,
        "POST" => reqwest::Method::POST,
        other => return Err(format!("Unsupported HTTP method: {other}")),
    };
    let parsed_url = reqwest::Url::parse(url.trim()).map_err(|e| format!("Invalid URL: {e}"))?;
    match parsed_url.scheme() {
        "http" | "https" => Ok((parsed_method, parsed_url)),
        scheme => Err(format!(
            "Unsupported URL scheme: {scheme} (only http/https allowed)"
        )),
    }
}

pub fn format_reqwest_error(err: &reqwest::Error) -> String {
    let detail = err.to_string();
    let lower = detail.to_ascii_lowercase();
    if err.is_timeout() {
        format!("Request timed out: {detail}")
    } else if lower.contains("dns")
        || lower.contains("no such host")
        || lower.contains("failed to lookup address")
        || lower.contains("name or service not known")
    {
        format!("DNS resolution failed: {detail}")
    } else if lower.contains("connection refused") || lower.contains("actively refused") {
        format!("Connection refused: {detail}")
    } else if lower.contains("tls")
        || lower.contains("ssl")
        || lower.contains("certificate")
        || lower.contains("handshake")
    {
        format!("TLS/SSL error: {detail}")
    } else if lower.contains("proxy") {
        format!("Proxy error: {detail}")
    } else if err.is_connect() {
        format!("Connection failed: {detail}")
    } else {
        format!("Network error: {detail}")
    }
}

fn shared_client(timeout_ms: u64) -> Result<reqwest::Client, String> {
    static BASE: OnceLock<Result<reqwest::Client, String>> = OnceLock::new();
    let clamped = timeout_ms.clamp(MIN_TIMEOUT_MS, MAX_TIMEOUT_MS);
    if clamped == DEFAULT_TIMEOUT_MS {
        if let Some(Ok(client)) = BASE.get() {
            return Ok(client.clone());
        }
    }
    let client = reqwest::Client::builder()
        .timeout(Duration::from_millis(clamped))
        .connect_timeout(Duration::from_secs(20))
        .build()
        .map_err(|e| format!("Failed to build HTTP client: {e}"))?;
    if clamped == DEFAULT_TIMEOUT_MS {
        let _ = BASE.set(Ok(client.clone()));
    }
    Ok(client)
}

async fn execute_request(req: reqwest::RequestBuilder) -> Result<AiHttpResponsePayload, String> {
    let res = req.send().await.map_err(|e| format_reqwest_error(&e))?;
    let status = res.status().as_u16();
    let ok = res.status().is_success();
    let mut headers = HashMap::new();
    for (name, value) in res.headers().iter() {
        if let Ok(val_str) = value.to_str() {
            headers.insert(name.as_str().to_ascii_lowercase(), val_str.to_string());
        }
    }
    let body = res
        .text()
        .await
        .map_err(|e| format!("Failed to read response body: {e}"))?;
    Ok(AiHttpResponsePayload {
        status,
        ok,
        headers,
        body,
    })
}

#[tauri::command]
pub async fn ai_http_request(
    state: State<'_, AiHttpState>,
    payload: AiHttpRequestPayload,
) -> Result<AiHttpResponsePayload, String> {
    let (method, url) = validate_ai_http_request(&payload.method, &payload.url)?;
    let timeout_ms = payload
        .timeout_ms
        .unwrap_or(DEFAULT_TIMEOUT_MS)
        .clamp(MIN_TIMEOUT_MS, MAX_TIMEOUT_MS);
    let client = shared_client(timeout_ms)?;

    let mut req = client.request(method, url);
    for (k, v) in payload.headers {
        let key_lower = k.trim().to_ascii_lowercase();
        if key_lower.is_empty()
            || key_lower == "host"
            || key_lower == "content-length"
            || key_lower == "connection"
            || key_lower == "origin"
        {
            continue;
        }
        req = req.header(k.trim(), v);
    }
    if let Some(body) = payload.body {
        req = req.body(body);
    }

    let request_id = payload.request_id.filter(|s| !s.trim().is_empty());
    if let Some(id) = request_id {
        let (tx, mut rx) = tauri::async_runtime::channel::<Result<AiHttpResponsePayload, String>>(1);
        let handle = tauri::async_runtime::spawn(async move {
            let out = execute_request(req).await;
            let _ = tx.send(out).await;
        });
        // Keep the JoinHandle registered while awaiting rx so `ai_http_cancel` can abort it mid-flight.
        state.register(id.clone(), handle);
        let result = rx.recv().await.unwrap_or_else(|| Err("ABORTED".to_string()));
        state.take(&id);
        return result;
    }

    execute_request(req).await
}

#[tauri::command]
pub fn ai_http_cancel(state: State<'_, AiHttpState>, request_id: String) -> bool {
    state.cancel(&request_id)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_allowed_methods_and_schemes() {
        assert!(validate_ai_http_request("GET", "https://api.minimaxi.com/v1/models").is_ok());
        assert!(
            validate_ai_http_request("post", "http://localhost:11434/v1/chat/completions").is_ok()
        );
        assert!(validate_ai_http_request("DELETE", "https://api.openai.com/v1/models").is_err());
        assert!(validate_ai_http_request("GET", "file:///etc/passwd").is_err());
        assert!(validate_ai_http_request("POST", "ftp://example.com/chat").is_err());
        assert!(validate_ai_http_request("POST", "not a url").is_err());
    }

    #[test]
    fn cancels_registered_request_id() {
        let state = AiHttpState::default();
        let handle = tauri::async_runtime::spawn(async {});
        state.register("req_1".to_string(), handle);
        assert!(state.cancel("req_1"));
        assert!(!state.cancel("req_1"));
    }
}
