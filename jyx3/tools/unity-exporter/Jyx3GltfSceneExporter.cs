// Self-contained Unity 2022.3 Batch Exporter for JYX3 (1:1 glTF 2.0 .glb + .meta.json)
// Invoked cleanly by jyx3/scripts/export-jyx2-3d.ts via temporary injection into Assets/Editor/_Jyx3TempExport/

using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Text;
using UnityEditor;
using UnityEditor.Animations;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.AI;
using UnityEngine.Animations;
using UnityEngine.Playables;
using UnityEngine.SceneManagement;

public static class Jyx3GltfSceneExporter
{
    private class ExportOptions
    {
        public string OutDir = "";
        public HashSet<string> OnlyFilters = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        public HashSet<string> ModFilters = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        public bool SkipModels = false;
        public bool SkipScenes = false;
        public bool SkipBattleScenes = false;
        public bool BattleOnly = false;
        public bool MetaOnly = false;
        public bool SkipExisting = false;
        public string CaptureRefsDir = "";
    }

    public static void RunFromArgs()
    {
        var opts = ParseArgs();
        if (string.IsNullOrEmpty(opts.OutDir))
        {
            Debug.LogError("[Jyx3Exporter] Missing --outDir argument.");
            EditorApplication.Exit(1);
            return;
        }

        try
        {
            Directory.CreateDirectory(opts.OutDir);
            Debug.Log($"[Jyx3Exporter] Starting 1:1 export -> {opts.OutDir}");

            var previousScenePath = SceneManager.GetActiveScene().path;

            if (!opts.SkipModels)
            {
                ExportAllCharacterModels(opts);
            }

            if (!opts.SkipScenes)
            {
                ExportChestAnimationClips(opts.OutDir);
                ExportAllScenes(opts);
            }

            if (!string.IsNullOrEmpty(previousScenePath) && File.Exists(previousScenePath))
            {
                EditorSceneManager.OpenScene(previousScenePath, OpenSceneMode.Single);
            }

            Debug.Log("[Jyx3Exporter] ALL EXPORTS COMPLETED SUCCESSFULLY.");
        }
        catch (Exception ex)
        {
            Debug.LogError($"[Jyx3Exporter] FATAL: {ex}");
            EditorApplication.Exit(2);
            return;
        }
    }

    private static ExportOptions ParseArgs()
    {
        var opts = new ExportOptions();
        var args = Environment.GetCommandLineArgs();
        for (int i = 0; i < args.Length; i++)
        {
            if (args[i] == "--outDir" && i + 1 < args.Length)
            {
                opts.OutDir = args[++i];
            }
            else if (args[i] == "--only" && i + 1 < args.Length)
            {
                var parts = args[++i].Split(new[] { ',', ' ', ';' }, StringSplitOptions.RemoveEmptyEntries);
                foreach (var p in parts)
                {
                    opts.OnlyFilters.Add(p.Trim());
                }
            }
            else if (args[i].StartsWith("--only=", StringComparison.Ordinal))
            {
                var raw = args[i].Substring("--only=".Length);
                var parts = raw.Split(new[] { ',', ' ', ';' }, StringSplitOptions.RemoveEmptyEntries);
                foreach (var p in parts)
                {
                    opts.OnlyFilters.Add(p.Trim());
                }
            }
            else if (args[i] == "--mod" && i + 1 < args.Length)
            {
                var parts = args[++i].Split(new[] { ',', ' ', ';' }, StringSplitOptions.RemoveEmptyEntries);
                foreach (var p in parts)
                {
                    opts.ModFilters.Add(p.Trim());
                }
            }
            else if (args[i].StartsWith("--mod=", StringComparison.Ordinal))
            {
                var raw = args[i].Substring("--mod=".Length);
                var parts = raw.Split(new[] { ',', ' ', ';' }, StringSplitOptions.RemoveEmptyEntries);
                foreach (var p in parts)
                {
                    opts.ModFilters.Add(p.Trim());
                }
            }
            else if (args[i] == "--skipModels")
            {
                opts.SkipModels = true;
            }
            else if (args[i] == "--skipScenes")
            {
                opts.SkipScenes = true;
            }
            else if (args[i] == "--skipBattleScenes")
            {
                opts.SkipBattleScenes = true;
            }
            else if (args[i] == "--battleOnly")
            {
                opts.BattleOnly = true;
            }
            else if (args[i] == "--metaOnly")
            {
                opts.MetaOnly = true;
            }
            else if (args[i] == "--skipExisting")
            {
                opts.SkipExisting = true;
            }
            else if (args[i] == "--captureRefs" && i + 1 < args.Length)
            {
                opts.CaptureRefsDir = args[++i];
            }
            else if (args[i].StartsWith("--captureRefs=", StringComparison.Ordinal))
            {
                opts.CaptureRefsDir = args[i].Substring("--captureRefs=".Length);
            }
        }
        return opts;
    }

    // =========================================================================
    // COORDINATE & JSON UTILITIES (Unity LH -> glTF/Three.js RH via S=diag(-1,1,1))
    // =========================================================================

    private static Vector3 ToGltfPos(Vector3 p) => new Vector3(-p.x, p.y, p.z);
    private static Vector3 ToGltfNormal(Vector3 n) => new Vector3(-n.x, n.y, n.z).normalized;
    private static Quaternion ToGltfRot(Quaternion q) => new Quaternion(q.x, -q.y, -q.z, q.w);

    private static float[] MatrixToGltfIbm(Matrix4x4 m)
    {
        // M' = S * M * S (negate row 0 except col 0, negate col 0 except row 0)
        // Written in column-major order for glTF
        return new[]
        {
            m.m00, -m.m10, -m.m20, -m.m30,
            -m.m01, m.m11, m.m21, m.m31,
            -m.m02, m.m12, m.m22, m.m32,
            -m.m03, m.m13, m.m23, m.m33
        };
    }

    private static string F(float v)
    {
        if (float.IsNaN(v) || float.IsInfinity(v)) v = 0f;
        return v.ToString("G6", CultureInfo.InvariantCulture);
    }

    private static string EscJson(string s)
    {
        if (string.IsNullOrEmpty(s)) return "\"\"";
        var sb = new StringBuilder(s.Length + 4);
        sb.Append('"');
        foreach (char c in s)
        {
            switch (c)
            {
                case '"': sb.Append("\\\""); break;
                case '\\': sb.Append("\\\\"); break;
                case '\b': sb.Append("\\b"); break;
                case '\f': sb.Append("\\f"); break;
                case '\n': sb.Append("\\n"); break;
                case '\r': sb.Append("\\r"); break;
                case '\t': sb.Append("\\t"); break;
                default:
                    if (c < ' ')
                    {
                        sb.Append("\\u").Append(((int)c).ToString("x4"));
                    }
                    else
                    {
                        sb.Append(c);
                    }
                    break;
            }
        }
        sb.Append('"');
        return sb.ToString();
    }

    private static string SanitizeFileName(string name)
    {
        var invalid = Path.GetInvalidFileNameChars();
        var sb = new StringBuilder(name.Length);
        foreach (char c in name)
        {
            if (Array.IndexOf(invalid, c) >= 0 || c == ' ')
                sb.Append('_');
            else
                sb.Append(c);
        }
        return sb.ToString();
    }

    private static string GetTransformPath(Transform t, Transform stopAt = null)
    {
        var parts = new List<string>();
        var cur = t;
        while (cur != null && cur != stopAt)
        {
            parts.Add(cur.name);
            cur = cur.parent;
        }
        parts.Reverse();
        return string.Join("/", parts);
    }

    // =========================================================================
    // GLB BINARY BUILDER
    // =========================================================================

    private class GltfBufferWriter
    {
        private readonly MemoryStream _stream = new MemoryStream();
        public readonly List<string> BufferViews = new List<string>();
        public readonly List<string> Accessors = new List<string>();
        public readonly List<string> Images = new List<string>();
        public readonly List<string> Samplers = new List<string>();
        public readonly List<string> Textures = new List<string>();
        public readonly List<string> Materials = new List<string>();
        public readonly List<string> Meshes = new List<string>();
        public readonly List<string> Nodes = new List<string>();
        public readonly List<string> Skins = new List<string>();
        public readonly List<string> Animations = new List<string>();
        public readonly List<int> RootNodes = new List<int>();

        private readonly Dictionary<string, int> _textureCache = new Dictionary<string, int>();
        private readonly Dictionary<int, int> _materialCache = new Dictionary<int, int>();
        private readonly Dictionary<string, int> _meshCache = new Dictionary<string, int>();
        private readonly Dictionary<int, bool> _hasAlphaCache = new Dictionary<int, bool>();

        private int _defaultSampler = -1;
        private int _clampSampler = -1;

        public int MaxTextureRes = 1024;
        public bool IsWorldMap = false;

        public static string ClassifyJyx2Shader(string shaderName)
        {
            if (string.IsNullOrEmpty(shaderName)) return "standard";
            if (shaderName.IndexOf("Lightbeam", StringComparison.OrdinalIgnoreCase) >= 0)
            {
                return "lightbeam";
            }
            if (shaderName.IndexOf("GhostShadow", StringComparison.OrdinalIgnoreCase) >= 0)
            {
                return "ghost";
            }
            if (shaderName.IndexOf("MK/Toon", StringComparison.OrdinalIgnoreCase) >= 0)
            {
                return "mktoon";
            }
            if (shaderName.IndexOf("Particles/", StringComparison.OrdinalIgnoreCase) >= 0 ||
                shaderName.IndexOf("Additive", StringComparison.OrdinalIgnoreCase) >= 0 ||
                shaderName.IndexOf("CenterGlow", StringComparison.OrdinalIgnoreCase) >= 0)
            {
                return "additive";
            }
            if (shaderName.IndexOf("Water", StringComparison.OrdinalIgnoreCase) >= 0 ||
                shaderName.IndexOf("SeaWave", StringComparison.OrdinalIgnoreCase) >= 0)
            {
                return "water";
            }
            if (shaderName.IndexOf("Grass", StringComparison.OrdinalIgnoreCase) >= 0)
            {
                return "grass";
            }
            if (shaderName.IndexOf("Leaf", StringComparison.OrdinalIgnoreCase) >= 0)
            {
                return "leaf";
            }
            if (shaderName.IndexOf("BigMapTree", StringComparison.OrdinalIgnoreCase) >= 0 ||
                shaderName.IndexOf("BillboardTree", StringComparison.OrdinalIgnoreCase) >= 0 ||
                shaderName.IndexOf("Amplify Shader 1", StringComparison.OrdinalIgnoreCase) >= 0)
            {
                return "billboard";
            }
            if (shaderName.IndexOf("Character", StringComparison.OrdinalIgnoreCase) >= 0)
            {
                return "character";
            }
            if (shaderName.IndexOf("Bigmap_Items", StringComparison.OrdinalIgnoreCase) >= 0)
            {
                return "bigmap_items";
            }
            if (shaderName.IndexOf("Custom/BigMap", StringComparison.OrdinalIgnoreCase) >= 0)
            {
                return "bigmap";
            }
            if (shaderName.IndexOf("SceneSuf", StringComparison.OrdinalIgnoreCase) >= 0)
            {
                return "scenesuf";
            }
            if (shaderName.IndexOf("StaticBakeObj", StringComparison.OrdinalIgnoreCase) >= 0)
            {
                return "static";
            }
            return "standard";
        }

        private void Align4()
        {
            long rem = _stream.Position & 3L;
            if (rem != 0)
            {
                for (long i = 0; i < 4 - rem; i++) _stream.WriteByte(0);
            }
        }

        public int AddBufferView(byte[] data, int target = 0)
        {
            Align4();
            int byteOffset = (int)_stream.Position;
            _stream.Write(data, 0, data.Length);
            int viewIdx = BufferViews.Count;
            if (target > 0)
                BufferViews.Add($"{{\"buffer\":0,\"byteOffset\":{byteOffset},\"byteLength\":{data.Length},\"target\":{target}}}");
            else
                BufferViews.Add($"{{\"buffer\":0,\"byteOffset\":{byteOffset},\"byteLength\":{data.Length}}}");
            return viewIdx;
        }

        public int AddAccessor(int bufferView, int componentType, int count, string type, float[] min = null, float[] max = null)
        {
            int idx = Accessors.Count;
            var sb = new StringBuilder();
            sb.Append($"{{\"bufferView\":{bufferView},\"componentType\":{componentType},\"count\":{count},\"type\":{EscJson(type)}");
            if (min != null && max != null)
            {
                sb.Append(",\"min\":[");
                for (int i = 0; i < min.Length; i++)
                {
                    if (i > 0) sb.Append(',');
                    sb.Append(F(min[i]));
                }
                sb.Append("],\"max\":[");
                for (int i = 0; i < max.Length; i++)
                {
                    if (i > 0) sb.Append(',');
                    sb.Append(F(max[i]));
                }
                sb.Append(']');
            }
            sb.Append('}');
            Accessors.Add(sb.ToString());
            return idx;
        }

        public int AddVec3Accessor(Vector3[] vecs)
        {
            var bytes = new byte[vecs.Length * 12];
            Vector3 min = new Vector3(float.MaxValue, float.MaxValue, float.MaxValue);
            Vector3 max = new Vector3(float.MinValue, float.MinValue, float.MinValue);
            for (int i = 0; i < vecs.Length; i++)
            {
                var v = vecs[i];
                if (v.x < min.x) min.x = v.x;
                if (v.y < min.y) min.y = v.y;
                if (v.z < min.z) min.z = v.z;
                if (v.x > max.x) max.x = v.x;
                if (v.y > max.y) max.y = v.y;
                if (v.z > max.z) max.z = v.z;
                Buffer.BlockCopy(BitConverter.GetBytes(v.x), 0, bytes, i * 12 + 0, 4);
                Buffer.BlockCopy(BitConverter.GetBytes(v.y), 0, bytes, i * 12 + 4, 4);
                Buffer.BlockCopy(BitConverter.GetBytes(v.z), 0, bytes, i * 12 + 8, 4);
            }
            int bv = AddBufferView(bytes, 34962);
            return AddAccessor(bv, 5126, vecs.Length, "VEC3",
                new[] { min.x, min.y, min.z },
                new[] { max.x, max.y, max.z });
        }

        public int AddVec2Accessor(Vector2[] vecs)
        {
            var bytes = new byte[vecs.Length * 8];
            for (int i = 0; i < vecs.Length; i++)
            {
                Buffer.BlockCopy(BitConverter.GetBytes(vecs[i].x), 0, bytes, i * 8 + 0, 4);
                Buffer.BlockCopy(BitConverter.GetBytes(vecs[i].y), 0, bytes, i * 8 + 4, 4);
            }
            int bv = AddBufferView(bytes, 34962);
            return AddAccessor(bv, 5126, vecs.Length, "VEC2");
        }

        public int AddVec4Accessor(Vector4[] vecs)
        {
            var bytes = new byte[vecs.Length * 16];
            for (int i = 0; i < vecs.Length; i++)
            {
                Buffer.BlockCopy(BitConverter.GetBytes(vecs[i].x), 0, bytes, i * 16 + 0, 4);
                Buffer.BlockCopy(BitConverter.GetBytes(vecs[i].y), 0, bytes, i * 16 + 4, 4);
                Buffer.BlockCopy(BitConverter.GetBytes(vecs[i].z), 0, bytes, i * 16 + 8, 4);
                Buffer.BlockCopy(BitConverter.GetBytes(vecs[i].w), 0, bytes, i * 16 + 12, 4);
            }
            int bv = AddBufferView(bytes, 34962);
            return AddAccessor(bv, 5126, vecs.Length, "VEC4");
        }

        public int AddFloatAccessor(float[] vals, bool withMinMax = false)
        {
            var bytes = new byte[vals.Length * 4];
            float min = float.MaxValue, max = float.MinValue;
            for (int i = 0; i < vals.Length; i++)
            {
                if (vals[i] < min) min = vals[i];
                if (vals[i] > max) max = vals[i];
                Buffer.BlockCopy(BitConverter.GetBytes(vals[i]), 0, bytes, i * 4, 4);
            }
            int bv = AddBufferView(bytes);
            return withMinMax
                ? AddAccessor(bv, 5126, vals.Length, "SCALAR", new[] { min }, new[] { max })
                : AddAccessor(bv, 5126, vals.Length, "SCALAR");
        }

        public int AddUShort4Accessor(ushort[] vals)
        {
            int count = vals.Length / 4;
            var bytes = new byte[vals.Length * 2];
            Buffer.BlockCopy(vals, 0, bytes, 0, bytes.Length);
            int bv = AddBufferView(bytes, 34962);
            return AddAccessor(bv, 5123, count, "VEC4");
        }

        public int AddUInt32IndicesAccessor(int[] indices)
        {
            var bytes = new byte[indices.Length * 4];
            for (int i = 0; i < indices.Length; i++)
            {
                Buffer.BlockCopy(BitConverter.GetBytes((uint)indices[i]), 0, bytes, i * 4, 4);
            }
            int bv = AddBufferView(bytes, 34963);
            return AddAccessor(bv, 5125, indices.Length, "SCALAR");
        }

        public int AddMat4ArrayAccessor(float[] flatMatrices)
        {
            int count = flatMatrices.Length / 16;
            var bytes = new byte[flatMatrices.Length * 4];
            Buffer.BlockCopy(flatMatrices, 0, bytes, 0, bytes.Length);
            int bv = AddBufferView(bytes);
            return AddAccessor(bv, 5126, count, "MAT4");
        }

        public int EnsureSampler(bool clamp = false)
        {
            if (clamp)
            {
                if (_clampSampler < 0)
                {
                    _clampSampler = Samplers.Count;
                    Samplers.Add("{\"magFilter\":9729,\"minFilter\":9987,\"wrapS\":33071,\"wrapT\":33071}");
                }
                return _clampSampler;
            }
            if (_defaultSampler < 0)
            {
                _defaultSampler = Samplers.Count;
                Samplers.Add("{\"magFilter\":9729,\"minFilter\":9987,\"wrapS\":10497,\"wrapT\":10497}");
            }
            return _defaultSampler;
        }

        public int AddImageBytes(byte[] bytes, string mimeType, string cacheKey = null, bool clamp = false)
        {
            if (!string.IsNullOrEmpty(cacheKey) && _textureCache.TryGetValue(cacheKey, out int existing))
            {
                return existing;
            }
            int bv = AddBufferView(bytes);
            int imgIdx = Images.Count;
            Images.Add($"{{\"bufferView\":{bv},\"mimeType\":{EscJson(mimeType)}}}");
            int texIdx = Textures.Count;
            int sampler = EnsureSampler(clamp);
            Textures.Add($"{{\"sampler\":{sampler},\"source\":{imgIdx}}}");
            if (!string.IsNullOrEmpty(cacheKey))
            {
                _textureCache[cacheKey] = texIdx;
            }
            return texIdx;
        }

        public int AddUnityTexture(Texture tex, bool preserveAlpha, out bool hasRealAlpha, bool forcePng = false)
        {
            hasRealAlpha = false;
            if (tex == null) return -1;

            string key = tex.GetInstanceID() + (forcePng ? ":P" : (preserveAlpha ? ":A" : ":O"));
            if (_textureCache.TryGetValue(key, out int cached))
            {
                _hasAlphaCache.TryGetValue(cached, out hasRealAlpha);
                return cached;
            }

            int maxDim = IsWorldMap ? Mathf.Max(MaxTextureRes, 1024) : MaxTextureRes;
            Texture2D readable = CopyTextureReadable(tex, maxDim, srgb: !forcePng);
            if (readable == null) return -1;

            try
            {
                if (preserveAlpha)
                {
                    var pixels = readable.GetPixels32();
                    for (int i = 0; i < pixels.Length; i++)
                    {
                        if (pixels[i].a < 250)
                        {
                            hasRealAlpha = true;
                            break;
                        }
                    }
                }

                byte[] encoded = (forcePng || hasRealAlpha) ? readable.EncodeToPNG() : readable.EncodeToJPG(84);
                string mime = (forcePng || hasRealAlpha) ? "image/png" : "image/jpeg";
                int texIdx = AddImageBytes(encoded, mime, key);
                _hasAlphaCache[texIdx] = hasRealAlpha;
                return texIdx;
            }
            finally
            {
                UnityEngine.Object.DestroyImmediate(readable);
            }
        }

        public int AddUnityMaterial(Material mat, out Vector2 texScale, out Vector2 texOffset)
        {
            texScale = Vector2.one;
            texOffset = Vector2.zero;

            if (mat == null)
            {
                return GetOrCreateDefaultMaterial();
            }

            string shaderName = mat.shader != null ? mat.shader.name : "";
            string jyx2Shader = ClassifyJyx2Shader(shaderName);
            string texProp = FindMainTexProperty(mat, shaderName);
            if (!string.IsNullOrEmpty(texProp))
            {
                texScale = mat.GetTextureScale(texProp);
                texOffset = mat.GetTextureOffset(texProp);
                if (texScale == Vector2.zero) texScale = Vector2.one;
            }

            int matId = mat.GetInstanceID();
            if (_materialCache.TryGetValue(matId, out int cachedMat))
            {
                return cachedMat;
            }

            bool isWater = jyx2Shader == "water";
            bool isAdditive = jyx2Shader == "additive";
            bool isLightbeam = jyx2Shader == "lightbeam";
            bool isGhost = jyx2Shader == "ghost";

            bool isCutout = !isAdditive && !isLightbeam && !isGhost && (
                            jyx2Shader == "grass" ||
                            jyx2Shader == "leaf" ||
                            jyx2Shader == "billboard" ||
                            shaderName.IndexOf("Cutout", StringComparison.OrdinalIgnoreCase) >= 0 ||
                            shaderName.IndexOf("BillboardTree", StringComparison.OrdinalIgnoreCase) >= 0 ||
                            string.Equals(mat.GetTag("RenderType", false, ""), "TransparentCutout", StringComparison.OrdinalIgnoreCase));

            bool isTransparent = isWater || isAdditive || isLightbeam || isGhost ||
                                 string.Equals(mat.GetTag("RenderType", false, ""), "Transparent", StringComparison.OrdinalIgnoreCase);

            // Detect multi-layer splat terrain/surface materials
            Texture bakedSplat = TryBakeSplatMaterialTexture(mat, shaderName);
            int texIdx = -1;
            bool texHasAlpha = false;
            if (bakedSplat != null)
            {
                var baked2D = bakedSplat as Texture2D;
                if (baked2D != null)
                {
                    byte[] jpg = baked2D.EncodeToJPG(86);
                    texIdx = AddImageBytes(jpg, "image/jpeg", "splat:" + matId);
                    UnityEngine.Object.DestroyImmediate(baked2D);
                    texScale = Vector2.one;
                    texOffset = Vector2.zero;
                }
            }
            else if (!isGhost && !string.IsNullOrEmpty(texProp))
            {
                Texture t = mat.GetTexture(texProp);
                if (t != null)
                {
                    texIdx = AddUnityTexture(t, isCutout || (isTransparent && !isLightbeam), out texHasAlpha, forcePng: isLightbeam);
                }
            }

            Color col = Color.white;
            if (isWater)
            {
                if (mat.HasProperty("_WaterColor")) col = mat.GetColor("_WaterColor");
                else if (mat.HasProperty("_Color")) col = mat.GetColor("_Color");
                else col = new Color(0.15f, 0.58f, 0.78f, 0.78f);
                if (col.a < 0.25f) col.a = 0.78f;
            }
            else
            {
                // StaticBakeObj, Leaf, Grass use _MainColor * _MainTex in their surface shader
                if ((jyx2Shader == "static" || jyx2Shader == "leaf" || jyx2Shader == "grass") && mat.HasProperty("_MainColor"))
                {
                    col = mat.GetColor("_MainColor");
                }
                else if (mat.HasProperty("_Color")) col = mat.GetColor("_Color");
                else if (mat.HasProperty("_BaseColor")) col = mat.GetColor("_BaseColor");
                else if (mat.HasProperty("_MainColor")) col = mat.GetColor("_MainColor");

                // Critical: jyx2 shaders (StaticBakeObj, Leaf, Grass, Bigmap_Items, Character) set alpha=0 on opaque/cutout
                if (!isTransparent)
                {
                    col.a = 1f;
                }
                else if (col.a <= 0.01f && !isLightbeam)
                {
                    col.a = 0.85f;
                }
            }

            // Convert sRGB Material Color -> Linear for glTF baseColorFactor
            Color lin = col.linear;
            float r = Mathf.Clamp01(lin.r);
            float g = Mathf.Clamp01(lin.g);
            float b = Mathf.Clamp01(lin.b);
            float a = Mathf.Clamp01(col.a);

            // Export ONLY active Unity emission (fixes MKToonFree materials that have leftover grey _EmissionColor with _MKTOON_EMISSION off)
            int emTexIdx = -1;
            Color emLin = Color.black;
            bool allowEmission =
                (jyx2Shader == "static") ||
                (jyx2Shader == "mktoon" && mat.IsKeywordEnabled("_MKTOON_EMISSION")) ||
                (jyx2Shader == "standard" && mat.IsKeywordEnabled("_EMISSION"));

            if (allowEmission && mat.HasProperty("_EmissionColor"))
            {
                Color emCol = mat.GetColor("_EmissionColor");
                emLin = emCol.linear;
                if (emLin.r > 0.005f || emLin.g > 0.005f || emLin.b > 0.005f)
                {
                    Texture emTex = mat.HasProperty("_EmissionTexture") ? mat.GetTexture("_EmissionTexture")
                        : (mat.HasProperty("_EmissionMap") ? mat.GetTexture("_EmissionMap") : null);
                    if (emTex != null)
                    {
                        emTexIdx = AddUnityTexture(emTex, preserveAlpha: false, out _);
                    }
                    else if (jyx2Shader == "mktoon")
                    {
                        // MKToon without EmissionMap shouldn't flood diffuse
                        emLin = Color.black;
                    }
                }
            }
            else if ((jyx2Shader == "scenesuf" || jyx2Shader == "bigmap_items") &&
                     mat.HasProperty("_IllumBool") && mat.GetFloat("_IllumBool") > 0.5f && texIdx >= 0)
            {
                emTexIdx = texIdx;
                emLin = new Color(0.55f, 0.55f, 0.55f, 1f);
            }

            bool hasEmission = emLin.r > 0.005f || emLin.g > 0.005f || emLin.b > 0.005f;
            float emR = Mathf.Clamp01(emLin.r);
            float emG = Mathf.Clamp01(emLin.g);
            float emB = Mathf.Clamp01(emLin.b);

            float metallic = 0.0f;
            float roughness = isWater ? 0.16f : 0.92f;

            string alphaMode = "OPAQUE";
            float alphaCutoff = 0.45f;
            bool doubleSided = isCutout || isWater;

            if (isCutout && texHasAlpha)
            {
                alphaMode = "MASK";
                if (mat.HasProperty("_Cutoff"))
                {
                    alphaCutoff = Mathf.Clamp(mat.GetFloat("_Cutoff"), 0.15f, 0.85f);
                }
            }
            else if (isWater || isAdditive || isLightbeam || isGhost || (isTransparent && (a < 0.99f || texHasAlpha)))
            {
                alphaMode = "BLEND";
            }

            var sb = new StringBuilder();
            sb.Append('{');
            sb.Append($"\"name\":{EscJson(mat.name)},");
            sb.Append("\"pbrMetallicRoughness\":{");
            sb.Append($"\"baseColorFactor\":[{F(r)},{F(g)},{F(b)},{F(a)}],");
            if (texIdx >= 0)
            {
                sb.Append($"\"baseColorTexture\":{{\"index\":{texIdx}}},");
            }
            sb.Append($"\"metallicFactor\":{F(metallic)},\"roughnessFactor\":{F(roughness)}");
            sb.Append('}');
            if (hasEmission)
            {
                if (emTexIdx >= 0)
                {
                    sb.Append($",\"emissiveTexture\":{{\"index\":{emTexIdx}}}");
                }
                sb.Append($",\"emissiveFactor\":[{F(emR)},{F(emG)},{F(emB)}]");
            }
            if (doubleSided) sb.Append(",\"doubleSided\":true");
            if (alphaMode == "MASK") sb.Append($",\"alphaMode\":\"MASK\",\"alphaCutoff\":{F(alphaCutoff)}");
            else if (alphaMode == "BLEND") sb.Append(",\"alphaMode\":\"BLEND\"");

            // Export rich Unity shader uniforms in glTF extras
            var extrasParts = new List<string>();
            extrasParts.Add($"\"jyx2Shader\":{EscJson(jyx2Shader)}");
            if (isWater)
            {
                extrasParts.Add("\"jyx2Water\":true");
                if (mat.HasProperty("_WaterShallowColor"))
                    extrasParts.Add($"\"waterShallowColor\":{ColorJson(mat.GetColor("_WaterShallowColor"))}");
                if ((mat.HasProperty("_Unlit") && mat.GetFloat("_Unlit") > 0.5f) || mat.IsKeywordEnabled("_UNLIT_ON"))
                    extrasParts.Add("\"waterUnlit\":true");
            }
            if (mat.HasProperty("_Steps")) extrasParts.Add($"\"steps\":{F(mat.GetFloat("_Steps"))}");
            if (mat.HasProperty("_ToonEffect")) extrasParts.Add($"\"toonEffect\":{F(mat.GetFloat("_ToonEffect"))}");

            if (isLightbeam)
            {
                if (mat.HasProperty("_Width")) extrasParts.Add($"\"lbWidth\":{F(mat.GetFloat("_Width"))}");
                if (mat.HasProperty("_Tweak")) extrasParts.Add($"\"lbTweak\":{F(mat.GetFloat("_Tweak"))}");
                if (mat.HasProperty("_DetailContrast")) extrasParts.Add($"\"lbDetailContrast\":{F(mat.GetFloat("_DetailContrast"))}");
                if (mat.HasProperty("_DetailTex"))
                {
                    var dScale = mat.GetTextureScale("_DetailTex");
                    extrasParts.Add($"\"lbDetailScaleX\":{F(dScale.x)}");
                    extrasParts.Add($"\"lbDetailScaleY\":{F(dScale.y)}");
                }
                if (mat.HasProperty("_DetailAnim"))
                {
                    var dAnim = mat.GetColor("_DetailAnim");
                    extrasParts.Add($"\"lbDetailAnimX\":{F(dAnim.r)}");
                    extrasParts.Add($"\"lbDetailAnimY\":{F(dAnim.g)}");
                }
            }
            else if (isGhost)
            {
                if (mat.HasProperty("_RimColor")) extrasParts.Add($"\"rimColor\":{ColorJson(mat.GetColor("_RimColor"))}");
                if (mat.HasProperty("_RimIntensity")) extrasParts.Add($"\"rimIntensity\":{F(mat.GetFloat("_RimIntensity"))}");
            }
            else if (jyx2Shader == "mktoon")
            {
                if (mat.HasProperty("_LightThreshold")) extrasParts.Add($"\"lightThreshold\":{F(mat.GetFloat("_LightThreshold"))}");
                if (mat.HasProperty("_LightSmoothness")) extrasParts.Add($"\"lightSmoothness\":{F(mat.GetFloat("_LightSmoothness"))}");
                if (mat.HasProperty("_ShadowIntensity")) extrasParts.Add($"\"shadowIntensity\":{F(mat.GetFloat("_ShadowIntensity"))}");
                if (mat.HasProperty("_ShadowColor")) extrasParts.Add($"\"shadowColor\":{ColorJson(mat.GetColor("_ShadowColor"))}");
                if (mat.HasProperty("_HighlightColor")) extrasParts.Add($"\"highlightColor\":{ColorJson(mat.GetColor("_HighlightColor"))}");
                if (mat.HasProperty("_OutlineSize")) extrasParts.Add($"\"outlineWidth\":{F(mat.GetFloat("_OutlineSize"))}");
                if (mat.HasProperty("_OutlineColor")) extrasParts.Add($"\"outlineColor\":{ColorJson(mat.GetColor("_OutlineColor"))}");
            }
            else if (jyx2Shader == "character" || jyx2Shader == "bigmap_items" || jyx2Shader == "scenesuf")
            {
                if (mat.HasProperty("_Outline")) extrasParts.Add($"\"outlineWidth\":{F(mat.GetFloat("_Outline"))}");
                if (mat.HasProperty("_Factor")) extrasParts.Add($"\"outlineFactor\":{F(mat.GetFloat("_Factor"))}");
                if (mat.HasProperty("_OutColor")) extrasParts.Add($"\"outlineColor\":{ColorJson(mat.GetColor("_OutColor"))}");
            }
            else if (jyx2Shader == "static")
            {
                if (mat.HasProperty("_ASEOutlineWidth")) extrasParts.Add($"\"outlineWidth\":{F(mat.GetFloat("_ASEOutlineWidth"))}");
                if (mat.HasProperty("_ASEOutlineColor")) extrasParts.Add($"\"outlineColor\":{ColorJson(mat.GetColor("_ASEOutlineColor"))}");
            }
            else if (jyx2Shader == "grass")
            {
                float wind = mat.HasProperty("_GlobalWind") ? mat.GetFloat("_GlobalWind") : 0f;
                if (mat.HasProperty("_OffsetScale"))
                {
                    var off = mat.GetVector("_OffsetScale");
                    if (Mathf.Abs(off.x) + Mathf.Abs(off.y) + Mathf.Abs(off.z) < 0.0001f) wind = 0f;
                }
                extrasParts.Add($"\"windStrength\":{F(wind)}");
            }

            bool hasDissolve = mat.IsKeywordEnabled("_DISSOLVE_ON") ||
                               (mat.HasProperty("_DissolveOn") && mat.GetFloat("_DissolveOn") > 0.5f);
            if (hasDissolve)
            {
                extrasParts.Add("\"jyx2Dissolve\":true");
                if (mat.HasProperty("_DissolveRatio")) extrasParts.Add($"\"dissolveRatio\":{F(mat.GetFloat("_DissolveRatio"))}");
                if (mat.HasProperty("_WorkDistance")) extrasParts.Add($"\"workDistance\":{F(mat.GetFloat("_WorkDistance"))}");
            }

            sb.Append($",\"extras\":{{{string.Join(",", extrasParts)}}}");
            sb.Append('}');

            int gltfMatIdx = Materials.Count;
            Materials.Add(sb.ToString());
            _materialCache[matId] = gltfMatIdx;
            return gltfMatIdx;
        }

        private int _defaultMatIdx = -1;
        public int GetOrCreateDefaultMaterial()
        {
            if (_defaultMatIdx >= 0) return _defaultMatIdx;
            _defaultMatIdx = Materials.Count;
            Materials.Add("{\"name\":\"DefaultJyx2Mat\",\"pbrMetallicRoughness\":{\"baseColorFactor\":[0.8,0.78,0.74,1],\"metallicFactor\":0.02,\"roughnessFactor\":0.9}}");
            return _defaultMatIdx;
        }

        public int AddPbrMaterialWithTexture(string name, int texIdx, float roughness = 0.9f, float[] factor = null, string extrasJson = null)
        {
            int idx = Materials.Count;
            var f = factor ?? new[] { 1f, 1f, 1f, 1f };
            var extrasPart = string.IsNullOrEmpty(extrasJson) ? "" : $",\"extras\":{extrasJson}";
            Materials.Add(
                $"{{\"name\":{EscJson(name)},\"pbrMetallicRoughness\":{{\"baseColorFactor\":[{F(f[0])},{F(f[1])},{F(f[2])},{F(f[3])}],\"baseColorTexture\":{{\"index\":{texIdx}}},\"metallicFactor\":0.0,\"roughnessFactor\":{F(roughness)}}}{extrasPart}}}"
            );
            return idx;
        }

        public int TryGetCachedMesh(string cacheKey)
        {
            return _meshCache.TryGetValue(cacheKey, out int idx) ? idx : -1;
        }

        public void CacheMesh(string cacheKey, int meshIdx)
        {
            _meshCache[cacheKey] = meshIdx;
        }

        public int AddNode(string name, Vector3 pos, Quaternion rot, Vector3 scale, int meshIdx = -1, int skinIdx = -1, List<int> children = null, string extrasJson = null)
        {
            int idx = Nodes.Count;
            var sb = new StringBuilder();
            sb.Append('{');
            sb.Append($"\"name\":{EscJson(name)}");
            sb.Append($",\"translation\":[{F(pos.x)},{F(pos.y)},{F(pos.z)}]");
            sb.Append($",\"rotation\":[{F(rot.x)},{F(rot.y)},{F(rot.z)},{F(rot.w)}]");
            sb.Append($",\"scale\":[{F(scale.x)},{F(scale.y)},{F(scale.z)}]");
            if (meshIdx >= 0) sb.Append($",\"mesh\":{meshIdx}");
            if (skinIdx >= 0) sb.Append($",\"skin\":{skinIdx}");
            if (children != null && children.Count > 0)
            {
                sb.Append(",\"children\":[");
                for (int i = 0; i < children.Count; i++)
                {
                    if (i > 0) sb.Append(',');
                    sb.Append(children[i]);
                }
                sb.Append(']');
            }
            if (!string.IsNullOrEmpty(extrasJson))
            {
                sb.Append($",\"extras\":{extrasJson}");
            }
            sb.Append('}');
            Nodes.Add(sb.ToString());
            return idx;
        }

        public void WriteGlb(string filePath)
        {
            Directory.CreateDirectory(Path.GetDirectoryName(filePath));
            Align4();
            byte[] binBytes = _stream.ToArray();

            var json = new StringBuilder();
            json.Append("{\"asset\":{\"version\":\"2.0\",\"generator\":\"Jyx3GltfSceneExporter\"}");
            json.Append(",\"scene\":0,\"scenes\":[{\"nodes\":[");
            for (int i = 0; i < RootNodes.Count; i++)
            {
                if (i > 0) json.Append(',');
                json.Append(RootNodes[i]);
            }
            json.Append("]}]");

            AppendJsonArray(json, "nodes", Nodes);
            AppendJsonArray(json, "meshes", Meshes);
            AppendJsonArray(json, "materials", Materials);
            AppendJsonArray(json, "textures", Textures);
            AppendJsonArray(json, "images", Images);
            AppendJsonArray(json, "samplers", Samplers);
            AppendJsonArray(json, "skins", Skins);
            AppendJsonArray(json, "animations", Animations);
            AppendJsonArray(json, "accessors", Accessors);
            AppendJsonArray(json, "bufferViews", BufferViews);
            json.Append($",\"buffers\":[{{\"byteLength\":{binBytes.Length}}}]");
            json.Append('}');

            byte[] jsonRaw = Encoding.UTF8.GetBytes(json.ToString());
            int jsonPad = (4 - (jsonRaw.Length & 3)) & 3;
            int jsonChunkLen = jsonRaw.Length + jsonPad;
            int binPad = (4 - (binBytes.Length & 3)) & 3;
            int binChunkLen = binBytes.Length + binPad;

            int totalLen = 12 + (8 + jsonChunkLen) + (binBytes.Length > 0 ? 8 + binChunkLen : 0);

            using (var fs = new FileStream(filePath, FileMode.Create, FileAccess.Write))
            using (var bw = new BinaryWriter(fs))
            {
                // GLB Header
                bw.Write(0x46546C67u); // "glTF"
                bw.Write(2u);          // version 2
                bw.Write((uint)totalLen);

                // JSON Chunk
                bw.Write((uint)jsonChunkLen);
                bw.Write(0x4E4F534Au); // "JSON"
                bw.Write(jsonRaw);
                for (int i = 0; i < jsonPad; i++) bw.Write((byte)0x20);

                // BIN Chunk
                if (binBytes.Length > 0)
                {
                    bw.Write((uint)binChunkLen);
                    bw.Write(0x004E4942u); // "BIN\0"
                    bw.Write(binBytes);
                    for (int i = 0; i < binPad; i++) bw.Write((byte)0x00);
                }
            }
        }

        private static void AppendJsonArray(StringBuilder sb, string key, List<string> items)
        {
            if (items == null || items.Count == 0) return;
            sb.Append($",\"{key}\":[");
            for (int i = 0; i < items.Count; i++)
            {
                if (i > 0) sb.Append(',');
                sb.Append(items[i]);
            }
            sb.Append(']');
        }

        private static string FindMainTexProperty(Material mat, string shaderName)
        {
            string[] candidates =
            {
                "_MainTex", "_BaseMap", "_TextureSample0", "_Albedo",
                "_WaterTex", "_Tex_01", "_Texture1", "_RChannelTex", "_Texture"
            };
            foreach (var prop in candidates)
            {
                if (mat.HasProperty(prop) && mat.GetTexture(prop) != null)
                {
                    return prop;
                }
            }
            return null;
        }

        private Texture TryBakeSplatMaterialTexture(Material mat, string shaderName)
        {
            // Handle BigMap 2-layer blend, SceneSufWith5tetures, Toon_Terrain, New Terrain
            if (shaderName.IndexOf("SceneSufWith5tetures", StringComparison.OrdinalIgnoreCase) >= 0 &&
                mat.HasProperty("_ControlTex"))
            {
                var ctrl = mat.GetTexture("_ControlTex");
                if (ctrl == null) return null;
                return CompositeRgbaSplat(
                    ctrl,
                    new[]
                    {
                        GetTexAndScale(mat, "_RChannelTex"),
                        GetTexAndScale(mat, "_GChannelTex"),
                        GetTexAndScale(mat, "_BChannelTex"),
                        GetTexAndScale(mat, "_AChannelTex"),
                    },
                    IsWorldMap ? 1024 : 512);
            }

            if ((shaderName.IndexOf("Toon_Terrain", StringComparison.OrdinalIgnoreCase) >= 0) &&
                mat.HasProperty("_controlTex"))
            {
                var ctrl = mat.GetTexture("_controlTex");
                if (ctrl == null) return null;
                return CompositeRgbaSplat(
                    ctrl,
                    new[]
                    {
                        GetTexAndScale(mat, "_Tex_01"),
                        GetTexAndScale(mat, "_Tex_02"),
                        GetTexAndScale(mat, "_Tex_03"),
                        GetTexAndScale(mat, "_Tex_04"),
                    },
                    IsWorldMap ? 1024 : 512);
            }

            if ((shaderName.IndexOf("New Terrain", StringComparison.OrdinalIgnoreCase) >= 0) &&
                mat.HasProperty("_ControlTexture1"))
            {
                var ctrl = mat.GetTexture("_ControlTexture1");
                if (ctrl == null) return null;
                return CompositeRgbaSplat(
                    ctrl,
                    new[]
                    {
                        GetTexAndScale(mat, "_Texture1"),
                        GetTexAndScale(mat, "_Texture2"),
                        GetTexAndScale(mat, "_Texture3"),
                        GetTexAndScale(mat, "_Texture4"),
                    },
                    IsWorldMap ? 1024 : 512);
            }

            if (shaderName.IndexOf("BigMap", StringComparison.OrdinalIgnoreCase) >= 0 &&
                mat.HasProperty("_MainTex") && mat.HasProperty("_MainTexTwo"))
            {
                var t1 = mat.GetTexture("_MainTex");
                var t2 = mat.GetTexture("_MainTexTwo");
                if (t1 != null && t2 != null)
                {
                    return CompositeAverageTwoTextures(t1, t2, 1024);
                }
            }

            return null;
        }

        private struct TexScalePair
        {
            public Texture Tex;
            public Vector2 Scale;
        }

        private static TexScalePair GetTexAndScale(Material m, string prop)
        {
            if (!m.HasProperty(prop)) return default;
            var t = m.GetTexture(prop);
            var s = m.GetTextureScale(prop);
            if (s == Vector2.zero) s = Vector2.one;
            return new TexScalePair { Tex = t, Scale = s };
        }

        private static Texture2D CompositeRgbaSplat(Texture ctrl, TexScalePair[] layers, int outSize)
        {
            var ctrlReadable = CopyTextureReadable(ctrl, Mathf.Min(outSize, 512), srgb: false);
            if (ctrlReadable == null) return null;

            var layerReads = new Texture2D[4];
            var layerPixels = new Color32[4][];
            var layerW = new int[4];
            var layerH = new int[4];
            for (int l = 0; l < 4; l++)
            {
                if (layers[l].Tex != null)
                {
                    layerReads[l] = CopyTextureReadable(layers[l].Tex, 256, srgb: true);
                    if (layerReads[l] != null)
                    {
                        layerPixels[l] = layerReads[l].GetPixels32();
                        layerW[l] = layerReads[l].width;
                        layerH[l] = layerReads[l].height;
                    }
                }
            }

            try
            {
                var outTex = new Texture2D(outSize, outSize, TextureFormat.RGBA32, false, false);
                var outCols = new Color32[outSize * outSize];
                for (int y = 0; y < outSize; y++)
                {
                    float v = (y + 0.5f) / outSize;
                    for (int x = 0; x < outSize; x++)
                    {
                        float u = (x + 0.5f) / outSize;
                        Color cw = ctrlReadable.GetPixelBilinear(u, v);
                        float rSum = 0, gSum = 0, bSum = 0, wSum = 0;
                        float[] w = { cw.r, cw.g, cw.b, cw.a };
                        for (int l = 0; l < 4; l++)
                        {
                            if (layerPixels[l] == null || w[l] <= 0.005f) continue;
                            float tu = Mathf.Repeat(u * layers[l].Scale.x, 1f);
                            float tv = Mathf.Repeat(v * layers[l].Scale.y, 1f);
                            int px = Mathf.Clamp((int)(tu * (layerW[l] - 1)), 0, layerW[l] - 1);
                            int py = Mathf.Clamp((int)(tv * (layerH[l] - 1)), 0, layerH[l] - 1);
                            Color32 lc = layerPixels[l][py * layerW[l] + px];
                            rSum += lc.r * w[l];
                            gSum += lc.g * w[l];
                            bSum += lc.b * w[l];
                            wSum += w[l];
                        }
                        if (wSum < 0.01f)
                        {
                            outCols[y * outSize + x] = new Color32(118, 128, 102, 255);
                        }
                        else
                        {
                            outCols[y * outSize + x] = new Color32(
                                (byte)Mathf.Clamp(rSum / wSum, 0, 255),
                                (byte)Mathf.Clamp(gSum / wSum, 0, 255),
                                (byte)Mathf.Clamp(bSum / wSum, 0, 255),
                                255);
                        }
                    }
                }
                outTex.SetPixels32(outCols);
                outTex.Apply(false, false);
                return outTex;
            }
            finally
            {
                UnityEngine.Object.DestroyImmediate(ctrlReadable);
                for (int l = 0; l < 4; l++)
                {
                    if (layerReads[l] != null) UnityEngine.Object.DestroyImmediate(layerReads[l]);
                }
            }
        }

        private static Texture2D CompositeAverageTwoTextures(Texture t1, Texture t2, int outSize)
        {
            var r1 = CopyTextureReadable(t1, outSize, srgb: true);
            if (r1 == null) return null;
            return r1;
        }
    }

    private static Texture2D CopyTextureReadable(Texture tex, int maxRes, bool srgb)
    {
        if (tex == null) return null;
        int w = Mathf.Max(4, tex.width);
        int h = Mathf.Max(4, tex.height);
        if (w > maxRes || h > maxRes)
        {
            float s = (float)maxRes / Mathf.Max(w, h);
            w = Mathf.Max(4, Mathf.RoundToInt(w * s));
            h = Mathf.Max(4, Mathf.RoundToInt(h * s));
        }

        var rt = RenderTexture.GetTemporary(
            w, h, 0, RenderTextureFormat.ARGB32,
            srgb ? RenderTextureReadWrite.sRGB : RenderTextureReadWrite.Linear);
        var prev = RenderTexture.active;
        try
        {
            Graphics.Blit(tex, rt);
            RenderTexture.active = rt;
            var copy = new Texture2D(w, h, TextureFormat.RGBA32, false, !srgb);
            copy.ReadPixels(new Rect(0, 0, w, h), 0, 0, false);
            copy.Apply(false, false);
            return copy;
        }
        catch
        {
            return null;
        }
        finally
        {
            RenderTexture.active = prev;
            RenderTexture.ReleaseTemporary(rt);
        }
    }

    // =========================================================================
    // MESH CONVERSION HELPERS
    // =========================================================================

    private static int AddMeshToGltf(
        GltfBufferWriter gltf,
        Mesh mesh,
        Material[] materials,
        bool isSkinned,
        out bool hasPrimitives)
    {
        hasPrimitives = false;
        if (mesh == null || mesh.vertexCount == 0 || mesh.subMeshCount == 0)
        {
            return -1;
        }

        var verts = mesh.vertices;
        if (verts == null || verts.Length == 0)
        {
            return -1;
        }

        // Convert materials first so we know main tex scale/offset for UV transformation
        int subCount = mesh.subMeshCount;
        var matIndices = new int[subCount];
        var texScales = new Vector2[subCount];
        var texOffsets = new Vector2[subCount];
        var matHashSb = new StringBuilder();

        for (int s = 0; s < subCount; s++)
        {
            Material mat = (materials != null && s < materials.Length) ? materials[s] : null;
            matIndices[s] = gltf.AddUnityMaterial(mat, out texScales[s], out texOffsets[s]);
            matHashSb.Append(matIndices[s]).Append(',');
        }

        string cacheKey = null;
        if (!isSkinned)
        {
            cacheKey = $"{mesh.GetInstanceID()}|{matHashSb}";
            int existing = gltf.TryGetCachedMesh(cacheKey);
            if (existing >= 0)
            {
                hasPrimitives = true;
                return existing;
            }
        }

        var norms = mesh.normals;
        bool hasNorms = norms != null && norms.Length == verts.Length;
        var uv0 = mesh.uv;
        bool hasUv0 = uv0 != null && uv0.Length == verts.Length;
        var boneWeights = isSkinned ? mesh.boneWeights : null;
        bool hasSkin = isSkinned && boneWeights != null && boneWeights.Length == verts.Length;

        var gVerts = new Vector3[verts.Length];
        var gNorms = new Vector3[verts.Length];

        for (int i = 0; i < verts.Length; i++)
        {
            gVerts[i] = ToGltfPos(verts[i]);
            gNorms[i] = hasNorms ? ToGltfNormal(norms[i]) : Vector3.up;
        }

        int posAcc = gltf.AddVec3Accessor(gVerts);
        int normAcc = gltf.AddVec3Accessor(gNorms);

        int[] uvAccPerSub = new int[subCount];
        if (hasUv0)
        {
            var uvCacheBySt = new Dictionary<string, int>();
            for (int s = 0; s < subCount; s++)
            {
                Vector2 sc = texScales[s];
                Vector2 of = texOffsets[s];
                string stKey = $"{F(sc.x)}|{F(sc.y)}|{F(of.x)}|{F(of.y)}";
                if (!uvCacheBySt.TryGetValue(stKey, out int acc))
                {
                    var gUv0 = new Vector2[verts.Length];
                    for (int i = 0; i < verts.Length; i++)
                    {
                        float u = uv0[i].x * sc.x + of.x;
                        float v = 1f - (uv0[i].y * sc.y + of.y);
                        gUv0[i] = new Vector2(u, v);
                    }
                    acc = gltf.AddVec2Accessor(gUv0);
                    uvCacheBySt[stKey] = acc;
                }
                uvAccPerSub[s] = acc;
            }
        }
        else
        {
            for (int s = 0; s < subCount; s++) uvAccPerSub[s] = -1;
        }

        int jointsAcc = -1;
        int weightsAcc = -1;
        if (hasSkin)
        {
            var jArr = new ushort[verts.Length * 4];
            var wArr = new Vector4[verts.Length];
            for (int i = 0; i < verts.Length; i++)
            {
                var bw = boneWeights[i];
                float sum = bw.weight0 + bw.weight1 + bw.weight2 + bw.weight3;
                if (sum <= 1e-6f)
                {
                    jArr[i * 4 + 0] = 0;
                    wArr[i] = new Vector4(1f, 0f, 0f, 0f);
                }
                else
                {
                    float inv = 1f / sum;
                    jArr[i * 4 + 0] = (ushort)Mathf.Max(0, bw.boneIndex0);
                    jArr[i * 4 + 1] = (ushort)Mathf.Max(0, bw.boneIndex1);
                    jArr[i * 4 + 2] = (ushort)Mathf.Max(0, bw.boneIndex2);
                    jArr[i * 4 + 3] = (ushort)Mathf.Max(0, bw.boneIndex3);
                    wArr[i] = new Vector4(bw.weight0 * inv, bw.weight1 * inv, bw.weight2 * inv, bw.weight3 * inv);
                }
            }
            jointsAcc = gltf.AddUShort4Accessor(jArr);
            weightsAcc = gltf.AddVec4Accessor(wArr);
        }

        var prims = new List<string>();
        for (int s = 0; s < subCount; s++)
        {
            var tris = mesh.GetTriangles(s);
            if (tris == null || tris.Length < 3) continue;

            // Flip triangle winding for X-mirroring: (0,1,2) -> (0,2,1)
            var flipped = new int[tris.Length];
            for (int i = 0; i < tris.Length; i += 3)
            {
                flipped[i + 0] = tris[i + 0];
                flipped[i + 1] = tris[i + 2];
                flipped[i + 2] = tris[i + 1];
            }

            int idxAcc = gltf.AddUInt32IndicesAccessor(flipped);
            var psb = new StringBuilder();
            psb.Append("{\"attributes\":{");
            psb.Append($"\"POSITION\":{posAcc},\"NORMAL\":{normAcc}");
            int uvAcc = uvAccPerSub[s];
            if (uvAcc >= 0) psb.Append($",\"TEXCOORD_0\":{uvAcc}");
            if (jointsAcc >= 0) psb.Append($",\"JOINTS_0\":{jointsAcc},\"WEIGHTS_0\":{weightsAcc}");
            psb.Append($"}},\"indices\":{idxAcc},\"material\":{matIndices[s]}}}");
            prims.Add(psb.ToString());
        }

        if (prims.Count == 0) return -1;
        hasPrimitives = true;

        int meshIdx = gltf.Meshes.Count;
        gltf.Meshes.Add($"{{\"name\":{EscJson(mesh.name)},\"primitives\":[{string.Join(",", prims)}]}}");
        if (!string.IsNullOrEmpty(cacheKey))
        {
            gltf.CacheMesh(cacheKey, meshIdx);
        }
        return meshIdx;
    }

    // =========================================================================
    // TERRAIN + TREE INSTANCES EXPORTER
    // =========================================================================

    private static string ExportTerrain(
        GltfBufferWriter gltf,
        Terrain terrain,
        bool isWorldMap,
        string outDir,
        string modKey,
        string sceneName,
        ref Vector3 bMin,
        ref Vector3 bMax)
    {
        var td = terrain.terrainData;
        if (td == null) return "null";

        Vector3 tPos = terrain.transform.position;
        Vector3 tSize = td.size;
        int gridN = isWorldMap ? 193 : 129;

        int vCount = gridN * gridN;
        var verts = new Vector3[vCount];
        var norms = new Vector3[vCount];
        var uvs = new Vector2[vCount];

        for (int iz = 0; iz < gridN; iz++)
        {
            float nz = (float)iz / (gridN - 1);
            for (int ix = 0; ix < gridN; ix++)
            {
                float nx = (float)ix / (gridN - 1);
                float h = td.GetInterpolatedHeight(nx, nz);
                Vector3 wp = new Vector3(tPos.x + nx * tSize.x, tPos.y + h, tPos.z + nz * tSize.z);
                Vector3 gp = ToGltfPos(wp);
                int vi = iz * gridN + ix;
                verts[vi] = gp;
                norms[vi] = ToGltfNormal(td.GetInterpolatedNormal(nx, nz));
                // Notice Texture2D Y=0 is bottom, glTF V=0 is TOP -> V = 1 - nz
                uvs[vi] = new Vector2(nx, 1f - nz);

                bMin = Vector3.Min(bMin, gp);
                bMax = Vector3.Max(bMax, gp);
            }
        }

        int triCount = (gridN - 1) * (gridN - 1) * 6;
        var indices = new int[triCount];
        int p = 0;
        for (int iz = 0; iz < gridN - 1; iz++)
        {
            for (int ix = 0; ix < gridN - 1; ix++)
            {
                int v00 = iz * gridN + ix;
                int v10 = v00 + 1;
                int v01 = (iz + 1) * gridN + ix;
                int v11 = v01 + 1;
                // Winding facing +Y under gx = -ux
                indices[p++] = v00; indices[p++] = v10; indices[p++] = v01;
                indices[p++] = v10; indices[p++] = v11; indices[p++] = v01;
            }
        }

        int matIdx = BakeTerrainCompositeMaterial(gltf, td, isWorldMap);
        string terrainSplatJson = ExportTerrainSplatData(td, outDir, modKey, sceneName);
        int posAcc = gltf.AddVec3Accessor(verts);
        int normAcc = gltf.AddVec3Accessor(norms);
        int uvAcc = gltf.AddVec2Accessor(uvs);
        int idxAcc = gltf.AddUInt32IndicesAccessor(indices);

        int meshIdx = gltf.Meshes.Count;
        gltf.Meshes.Add(
            $"{{\"name\":\"TerrainMesh\",\"primitives\":[{{\"attributes\":{{\"POSITION\":{posAcc},\"NORMAL\":{normAcc},\"TEXCOORD_0\":{uvAcc}}},\"indices\":{idxAcc},\"material\":{matIdx}}}]}}"
        );

        int terrainNode = gltf.AddNode(
            "Terrain",
            Vector3.zero, Quaternion.identity, Vector3.one,
            meshIdx: meshIdx,
            extrasJson: "{\"jyx2Terrain\":true}"
        );
        gltf.RootNodes.Add(terrainNode);

        // Export TerrainData.treeInstances using real tree prototype prefab meshes!
        var protos = td.treePrototypes;
        var treeInsts = td.treeInstances;
        if (protos != null && protos.Length > 0 && treeInsts != null && treeInsts.Length > 0)
        {
            var treeChildren = new List<int>();
            for (int i = 0; i < treeInsts.Length; i++)
            {
                var inst = treeInsts[i];
                if (inst.prototypeIndex < 0 || inst.prototypeIndex >= protos.Length) continue;
                var prefab = protos[inst.prototypeIndex].prefab;
                if (prefab == null) continue;

                Vector3 wp = tPos + Vector3.Scale(inst.position, tSize);
                Quaternion rot = Quaternion.Euler(0f, inst.rotation * Mathf.Rad2Deg, 0f);
                Vector3 scl = new Vector3(inst.widthScale, inst.heightScale, inst.widthScale);

                int treeNode = ExportPrefabSubtreeAsNode(
                    gltf,
                    prefab,
                    $"Tree_{i}_{prefab.name}",
                    ToGltfPos(wp),
                    ToGltfRot(rot),
                    scl);
                if (treeNode >= 0) treeChildren.Add(treeNode);
            }

            if (treeChildren.Count > 0)
            {
                int treesGroup = gltf.AddNode("TerrainTrees", Vector3.zero, Quaternion.identity, Vector3.one, children: treeChildren);
                gltf.RootNodes.Add(treesGroup);
            }
        }
        return terrainSplatJson;
    }

    private static string ExportTerrainSplatData(TerrainData td, string outDir, string modKey, string sceneName)
    {
        var layers = td.terrainLayers;
        if (layers == null || layers.Length == 0) return "null";

        int layerCount = Mathf.Min(layers.Length, 8);
        string tilesDir = Path.Combine(outDir, "terrain-tiles");
        Directory.CreateDirectory(tilesDir);
        string sceneOutDir = Path.Combine(outDir, "scenes", modKey);
        Directory.CreateDirectory(sceneOutDir);

        var layerJsons = new List<string>();
        for (int i = 0; i < layerCount; i++)
        {
            var layer = layers[i];
            if (layer == null || layer.diffuseTexture == null)
            {
                layerJsons.Add("null");
                continue;
            }
            string texAssetPath = AssetDatabase.GetAssetPath(layer.diffuseTexture);
            string guid = string.IsNullOrEmpty(texAssetPath) ? layer.diffuseTexture.GetInstanceID().ToString() : AssetDatabase.AssetPathToGUID(texAssetPath);
            string safeTex = SanitizeFileName(layer.diffuseTexture.name);
            string tileFile = $"{safeTex}_{guid.Substring(0, Mathf.Min(8, guid.Length))}.jpg";
            string tileDisk = Path.Combine(tilesDir, tileFile);
            if (!File.Exists(tileDisk))
            {
                Texture2D readable = CopyTextureReadable(layer.diffuseTexture, 512, srgb: true);
                if (readable != null)
                {
                    try
                    {
                        File.WriteAllBytes(tileDisk, readable.EncodeToJPG(86));
                    }
                    finally
                    {
                        UnityEngine.Object.DestroyImmediate(readable);
                    }
                }
            }
            float rx = layer.tileSize.x > 0.01f ? td.size.x / layer.tileSize.x : 16f;
            float ry = layer.tileSize.y > 0.01f ? td.size.z / layer.tileSize.y : 16f;
            string url = $"/assets/jyx2-3d/terrain-tiles/{tileFile}";
            layerJsons.Add($"{{\"url\":{EscJson(url)},\"repeatX\":{F(rx)},\"repeatY\":{F(ry)}}}");
        }

        var splatUrls = new List<string>();
        int alphaW = td.alphamapWidth;
        int alphaH = td.alphamapHeight;
        int alphaLayers = td.alphamapLayers;
        if (alphaW > 0 && alphaH > 0 && alphaLayers > 0)
        {
            float[,,] alphamaps = td.GetAlphamaps(0, 0, alphaW, alphaH);
            int numSplatTex = (layerCount > 4 && alphaLayers > 4) ? 2 : 1;
            for (int s = 0; s < numSplatTex; s++)
            {
                var splatTex = new Texture2D(alphaW, alphaH, TextureFormat.RGBA32, false, true);
                var cols = new Color32[alphaW * alphaH];
                int baseL = s * 4;
                for (int y = 0; y < alphaH; y++)
                {
                    for (int x = 0; x < alphaW; x++)
                    {
                        byte c0 = (baseL + 0 < alphaLayers) ? (byte)Mathf.Clamp(alphamaps[y, x, baseL + 0] * 255f, 0f, 255f) : (byte)0;
                        byte c1 = (baseL + 1 < alphaLayers) ? (byte)Mathf.Clamp(alphamaps[y, x, baseL + 1] * 255f, 0f, 255f) : (byte)0;
                        byte c2 = (baseL + 2 < alphaLayers) ? (byte)Mathf.Clamp(alphamaps[y, x, baseL + 2] * 255f, 0f, 255f) : (byte)0;
                        byte c3 = (baseL + 3 < alphaLayers) ? (byte)Mathf.Clamp(alphamaps[y, x, baseL + 3] * 255f, 0f, 255f) : (byte)0;
                        cols[y * alphaW + x] = new Color32(c0, c1, c2, c3);
                    }
                }
                splatTex.SetPixels32(cols);
                splatTex.Apply(false, false);
                string splatName = $"{sceneName}.splat{s}.png";
                File.WriteAllBytes(Path.Combine(sceneOutDir, splatName), splatTex.EncodeToPNG());
                UnityEngine.Object.DestroyImmediate(splatTex);
                splatUrls.Add(EscJson($"/assets/jyx2-3d/scenes/{modKey}/{splatName}"));
            }
        }

        return $"{{\"splatUrls\":[{string.Join(",", splatUrls)}],\"layers\":[{string.Join(",", layerJsons)}]}}";
    }

    private static int ExportPrefabSubtreeAsNode(
        GltfBufferWriter gltf,
        GameObject prefab,
        string rootName,
        Vector3 rootPos,
        Quaternion rootRot,
        Vector3 rootScale)
    {
        var mfs = prefab.GetComponentsInChildren<MeshFilter>(false);
        if (mfs == null || mfs.Length == 0) return -1;

        var childNodes = new List<int>();
        foreach (var mf in mfs)
        {
            var mr = mf.GetComponent<MeshRenderer>();
            if (mr == null || !mr.enabled || mf.sharedMesh == null) continue;
            int mIdx = AddMeshToGltf(gltf, mf.sharedMesh, mr.sharedMaterials, false, out bool ok);
            if (!ok || mIdx < 0) continue;

            if (mf.transform == prefab.transform && mfs.Length == 1)
            {
                return gltf.AddNode(rootName, rootPos, rootRot, rootScale, meshIdx: mIdx);
            }

            // Compute local offset inside prefab
            Matrix4x4 localMat = prefab.transform.worldToLocalMatrix * mf.transform.localToWorldMatrix;
            Vector3 lp = localMat.GetColumn(3);
            Vector3 ls = mf.transform == prefab.transform ? Vector3.one : mf.transform.lossyScale;
            Quaternion lr = localMat.rotation;
            childNodes.Add(gltf.AddNode(mf.name, ToGltfPos(lp), ToGltfRot(lr), ls, meshIdx: mIdx));
        }

        if (childNodes.Count == 0) return -1;
        return gltf.AddNode(rootName, rootPos, rootRot, rootScale, children: childNodes);
    }

    private static int BakeTerrainCompositeMaterial(GltfBufferWriter gltf, TerrainData td, bool isWorldMap)
    {
        int outSize = isWorldMap ? 2048 : 1024;
        var layers = td.terrainLayers;
        if (layers == null || layers.Length == 0)
        {
            return gltf.GetOrCreateDefaultMaterial();
        }

        int alphaW = td.alphamapWidth;
        int alphaH = td.alphamapHeight;
        int alphaLayers = td.alphamapLayers;
        float[,,] alphamaps = (alphaW > 0 && alphaH > 0 && alphaLayers > 0)
            ? td.GetAlphamaps(0, 0, alphaW, alphaH)
            : null;

        int layerCount = Mathf.Min(layers.Length, 8);
        var layerTex = new Texture2D[layerCount];
        var layerPix = new Color32[layerCount][];
        var layerW = new int[layerCount];
        var layerH = new int[layerCount];
        var tileCountX = new float[layerCount];
        var tileCountZ = new float[layerCount];

        for (int i = 0; i < layerCount; i++)
        {
            var layer = layers[i];
            if (layer == null) continue;
            tileCountX[i] = layer.tileSize.x > 0.01f ? td.size.x / layer.tileSize.x : 16f;
            tileCountZ[i] = layer.tileSize.y > 0.01f ? td.size.z / layer.tileSize.y : 16f;
            if (layer.diffuseTexture != null)
            {
                layerTex[i] = CopyTextureReadable(layer.diffuseTexture, 256, srgb: true);
                if (layerTex[i] != null)
                {
                    layerPix[i] = layerTex[i].GetPixels32();
                    layerW[i] = layerTex[i].width;
                    layerH[i] = layerTex[i].height;
                }
            }
        }

        try
        {
            var composite = new Texture2D(outSize, outSize, TextureFormat.RGBA32, false, false);
            var outCols = new Color32[outSize * outSize];

            for (int y = 0; y < outSize; y++)
            {
                float nz = (float)y / (outSize - 1);
                int ay = alphamaps != null ? Mathf.Clamp(Mathf.RoundToInt(nz * (alphaH - 1)), 0, alphaH - 1) : 0;
                for (int x = 0; x < outSize; x++)
                {
                    float nx = (float)x / (outSize - 1);
                    int ax = alphamaps != null ? Mathf.Clamp(Mathf.RoundToInt(nx * (alphaW - 1)), 0, alphaW - 1) : 0;

                    float rSum = 0, gSum = 0, bSum = 0, wSum = 0;
                    for (int l = 0; l < layerCount; l++)
                    {
                        if (layerPix[l] == null) continue;
                        float w = (alphamaps != null && l < alphaLayers) ? alphamaps[ay, ax, l] : (l == 0 ? 1f : 0f);
                        if (w <= 0.005f) continue;

                        float u = Mathf.Repeat(nx * tileCountX[l], 1f);
                        float v = Mathf.Repeat(nz * tileCountZ[l], 1f);
                        int px = Mathf.Clamp((int)(u * (layerW[l] - 1)), 0, layerW[l] - 1);
                        int py = Mathf.Clamp((int)(v * (layerH[l] - 1)), 0, layerH[l] - 1);
                        Color32 c = layerPix[l][py * layerW[l] + px];
                        rSum += c.r * w;
                        gSum += c.g * w;
                        bSum += c.b * w;
                        wSum += w;
                    }

                    if (wSum < 0.01f)
                    {
                        outCols[y * outSize + x] = new Color32(105, 118, 86, 255);
                    }
                    else
                    {
                        outCols[y * outSize + x] = new Color32(
                            (byte)Mathf.Clamp(rSum / wSum, 0, 255),
                            (byte)Mathf.Clamp(gSum / wSum, 0, 255),
                            (byte)Mathf.Clamp(bSum / wSum, 0, 255),
                            255);
                    }
                }
            }

            composite.SetPixels32(outCols);
            composite.Apply(false, false);
            byte[] jpg = composite.EncodeToJPG(86);
            UnityEngine.Object.DestroyImmediate(composite);

            int texIdx = gltf.AddImageBytes(jpg, "image/jpeg", clamp: true);
            return gltf.AddPbrMaterialWithTexture("TerrainCompositeMat", texIdx, roughness: 0.94f, extrasJson: "{\"jyx2Shader\":\"terrain\"}");
        }
        finally
        {
            for (int i = 0; i < layerCount; i++)
            {
                if (layerTex[i] != null) UnityEngine.Object.DestroyImmediate(layerTex[i]);
            }
        }
    }

    // =========================================================================
    // SKYBOX CUBEMAP EXPORTER
    // =========================================================================

    private static string ExportSkyboxIfAny(Material skyMat, string outDir, Dictionary<string, string> exportedSkyboxes)
    {
        if (skyMat == null) return null;
        string skyKey = SanitizeFileName(skyMat.name);
        if (string.IsNullOrEmpty(skyKey)) skyKey = "sky_" + Mathf.Abs(skyMat.GetInstanceID());

        if (exportedSkyboxes.TryGetValue(skyKey, out string existingRel))
        {
            return existingRel;
        }

        // 6-sided skybox properties in Unity
        Texture texFront = skyMat.HasProperty("_FrontTex") ? skyMat.GetTexture("_FrontTex") : null;
        Texture texBack = skyMat.HasProperty("_BackTex") ? skyMat.GetTexture("_BackTex") : null;
        Texture texLeft = skyMat.HasProperty("_LeftTex") ? skyMat.GetTexture("_LeftTex") : null;
        Texture texRight = skyMat.HasProperty("_RightTex") ? skyMat.GetTexture("_RightTex") : null;
        Texture texUp = skyMat.HasProperty("_UpTex") ? skyMat.GetTexture("_UpTex") : null;
        Texture texDown = skyMat.HasProperty("_DownTex") ? skyMat.GetTexture("_DownTex") : null;

        if (texFront == null && texBack == null && texLeft == null && texRight == null && texUp == null && texDown == null)
        {
            return null;
        }

        string skyDir = Path.Combine(outDir, "skyboxes", skyKey);
        Directory.CreateDirectory(skyDir);

        // Under S = diag(-1,1,1): +X <-> -X swap (px gets Left, nx gets Right) and horizontal mirror keeps panoramic horizon seamless!
        SaveSkyboxFace(texLeft, Path.Combine(skyDir, "px.jpg"), flipX: true);
        SaveSkyboxFace(texRight, Path.Combine(skyDir, "nx.jpg"), flipX: true);
        SaveSkyboxFace(texUp, Path.Combine(skyDir, "py.jpg"), flipX: true);
        SaveSkyboxFace(texDown, Path.Combine(skyDir, "ny.jpg"), flipX: true);
        SaveSkyboxFace(texFront, Path.Combine(skyDir, "pz.jpg"), flipX: true);
        SaveSkyboxFace(texBack, Path.Combine(skyDir, "nz.jpg"), flipX: true);

        string rel = $"/assets/jyx2-3d/skyboxes/{skyKey}";
        exportedSkyboxes[skyKey] = rel;
        return rel;
    }

    private static void SaveSkyboxFace(Texture tex, string dstPath, bool flipX)
    {
        if (File.Exists(dstPath)) return;
        Texture2D copy = tex != null ? CopyTextureReadable(tex, 512, srgb: true) : null;
        if (copy == null)
        {
            copy = new Texture2D(64, 64, TextureFormat.RGBA32, false, false);
            var fill = Enumerable.Repeat(new Color32(120, 155, 195, 255), 64 * 64).ToArray();
            copy.SetPixels32(fill);
            copy.Apply(false, false);
        }
        try
        {
            if (flipX)
            {
                int w = copy.width, h = copy.height;
                var src = copy.GetPixels32();
                var dst = new Color32[src.Length];
                for (int y = 0; y < h; y++)
                {
                    int row = y * w;
                    for (int x = 0; x < w; x++)
                    {
                        dst[row + x] = src[row + (w - 1 - x)];
                    }
                }
                copy.SetPixels32(dst);
                copy.Apply(false, false);
            }
            File.WriteAllBytes(dstPath, copy.EncodeToJPG(85));
        }
        finally
        {
            UnityEngine.Object.DestroyImmediate(copy);
        }
    }

    // =========================================================================
    // SCENE EXPORT (JYX2 GameMaps, BattlesMaps & SAMPLE Maps)
    // =========================================================================

    private static readonly HashSet<string> SkippedNodeNames = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
    {
        "NavOnlyForBake", "BattleboxRoot", "BattleboxBlock", "CameraGroup", "Main Camera",
        "LevelMasterBooster", "Triggers", "EventSystem", "Timeline",
        "Player", "PlayerRoot"
    };

    private static void ExportChestAnimationClips(string outDir)
    {
        string[] specs = new[]
        {
            "Box_1|Assets/3DScene/Model/Common/mode_01/Prefab/Box_1.prefab|",
            "Box_2|Assets/3DScene/Model/Common/mode_01/Prefab/Box_2.prefab|",
            "Box_3|Assets/3DScene/Model/Common/mode_01/Prefab/Box_3.prefab|",
            "Sark_1|Assets/3DScene/Model/Common/mode_01/Prefab/Sark_1.prefab|",
            "Sark_3|Assets/3DScene/Model/Common/mode_01/Prefab/Sark_3.prefab|",
            "Sark_4|Assets/3DScene/Model/Common/mode_01/Prefab/Sark_4.prefab|",
            "Baoxiang_02_Open|Assets/3DScene/Model/Common/BuildingParts/Others/Mesh/Baoxiang_02_Animation.FBX|Assets/3DScene/Model/Common/BuildingParts/Others/Mesh/Baoxiang_02_Animation.FBX"
        };

        var prevScene = SceneManager.GetActiveScene().path;
        EditorSceneManager.NewScene(NewSceneSetup.EmptyScene, NewSceneMode.Single);

        var entries = new List<string>();
        foreach (var spec in specs)
        {
            var parts = spec.Split('|');
            string key = parts[0];
            string prefabPath = parts[1];
            string clipOverridePath = parts.Length > 2 ? parts[2] : "";

            var prefab = AssetDatabase.LoadAssetAtPath<GameObject>(prefabPath);
            if (prefab == null) continue;

            GameObject inst = null;
            try
            {
                inst = (GameObject)PrefabUtility.InstantiatePrefab(prefab);
                if (inst == null) inst = UnityEngine.Object.Instantiate(prefab);
                inst.transform.position = Vector3.zero;
                inst.transform.rotation = Quaternion.identity;
                inst.transform.localScale = Vector3.one;

                var interact = inst.GetComponent<Jyx2.MapChestInteract>();
                AnimationClip clip = interact != null ? interact.clip : null;
                if (clip == null && !string.IsNullOrEmpty(clipOverridePath))
                {
                    clip = LoadAnimationClipFromAsset(clipOverridePath);
                }
                if (clip == null || clip.length <= 0.005f) continue;

                var children = new List<Transform>();
                foreach (Transform ch in inst.GetComponentsInChildren<Transform>(true))
                {
                    if (ch != inst.transform) children.Add(ch);
                }
                int cCount = children.Count;
                var restPos = new Vector3[cCount];
                var restRot = new Quaternion[cCount];
                for (int i = 0; i < cCount; i++)
                {
                    restPos[i] = ToGltfPos(children[i].localPosition);
                    restRot[i] = ToGltfRot(children[i].localRotation);
                }

                int frameCount = Mathf.Clamp(Mathf.CeilToInt(clip.length * 24f) + 1, 6, 48);
                float[] times = new float[frameCount];
                for (int f = 0; f < frameCount; f++)
                {
                    times[f] = (f == frameCount - 1) ? clip.length : (clip.length * f / (frameCount - 1));
                }

                var posFrames = new Vector3[cCount][];
                var rotFrames = new Quaternion[cCount][];
                for (int i = 0; i < cCount; i++)
                {
                    posFrames[i] = new Vector3[frameCount];
                    rotFrames[i] = new Quaternion[frameCount];
                }

                var anim = inst.GetComponent<Animator>();
                if (anim == null) anim = inst.AddComponent<Animator>();
                anim.enabled = true;
                anim.cullingMode = AnimatorCullingMode.AlwaysAnimate;
                anim.applyRootMotion = false;

                PlayableGraph graph = default;
                AnimationClipPlayable playable = default;
                bool usePlayable = !clip.legacy;
                try
                {
                    if (usePlayable)
                    {
                        graph = PlayableGraph.Create("ChestClipSample");
                        var output = AnimationPlayableOutput.Create(graph, "Anim", anim);
                        playable = AnimationClipPlayable.Create(graph, clip);
                        output.SetSourcePlayable(playable);
                        graph.SetTimeUpdateMode(DirectorUpdateMode.Manual);
                    }
                    for (int f = 0; f < frameCount; f++)
                    {
                        if (usePlayable)
                        {
                            playable.SetTime(times[f]);
                            graph.Evaluate(0f);
                        }
                        else
                        {
                            clip.SampleAnimation(inst, times[f]);
                        }
                        for (int i = 0; i < cCount; i++)
                        {
                            posFrames[i][f] = ToGltfPos(children[i].localPosition);
                            rotFrames[i][f] = ToGltfRot(children[i].localRotation);
                        }
                    }
                }
                finally
                {
                    if (graph.IsValid()) graph.Destroy();
                }

                var trackSb = new List<string>();
                for (int i = 0; i < cCount; i++)
                {
                    bool pVaries = (posFrames[i][frameCount - 1] - posFrames[i][0]).sqrMagnitude > 1e-6f;
                    bool rVaries = Mathf.Abs(Quaternion.Dot(rotFrames[i][0], rotFrames[i][frameCount - 1])) < 0.9999f;
                    for (int f = 1; f < frameCount && (!pVaries || !rVaries); f++)
                    {
                        if ((posFrames[i][f] - posFrames[i][0]).sqrMagnitude > 1e-6f) pVaries = true;
                        if (Mathf.Abs(Quaternion.Dot(rotFrames[i][0], rotFrames[i][f])) < 0.9999f) rVaries = true;
                    }
                    if (!pVaries && !rVaries) continue;

                    var pArr = string.Join(",", posFrames[i].Select(v => $"[{F(v.x)},{F(v.y)},{F(v.z)}]"));
                    var rArr = string.Join(",", rotFrames[i].Select(q => $"[{F(q.x)},{F(q.y)},{F(q.z)},{F(q.w)}]"));
                    trackSb.Add(
                        $"{{\"childName\":{EscJson(children[i].name)},\"positions\":[{pArr}],\"rotations\":[{rArr}]}}"
                    );
                }

                if (trackSb.Count > 0)
                {
                    string timesArr = string.Join(",", times.Select(F));
                    entries.Add(
                        $"  {EscJson(key)}: {{\"duration\":{F(clip.length)},\"times\":[{timesArr}],\"tracks\":[{string.Join(",", trackSb)}]}}"
                    );
                }
            }
            catch (Exception ex)
            {
                Debug.LogWarning($"[Jyx3Exporter] Failed chest clip {key}: {ex.Message}");
            }
            finally
            {
                if (inst != null) UnityEngine.Object.DestroyImmediate(inst);
            }
        }

        string outPath = Path.Combine(outDir, "chest-clips.json");
        File.WriteAllText(outPath, "{\n" + string.Join(",\n", entries) + "\n}\n", new UTF8Encoding(false));
        Debug.Log($"[Jyx3Exporter] Exported {entries.Count} chest animation clips -> {outPath}");
        if (!string.IsNullOrEmpty(prevScene) && File.Exists(prevScene))
        {
            EditorSceneManager.OpenScene(prevScene, OpenSceneMode.Single);
        }
    }

    private static void ExportAllScenes(ExportOptions opts)
    {
        var sceneEntries = new List<(string modKey, string unityPath, string sceneName, bool isBattle)>();

        CollectScenes(sceneEntries, "jyx2", "Assets/Mods/JYX2/Maps/GameMaps", false);
        CollectScenes(sceneEntries, "jyx2", "Assets/Mods/JYX2/Maps/BattlesMaps", true);
        CollectScenes(sceneEntries, "sample", "Assets/Mods/SAMPLE/Maps/GameMaps", false);
        CollectScenes(sceneEntries, "sample", "Assets/Mods/SAMPLE/Maps/BattlesMaps", true);
        CollectScenes(sceneEntries, "xiastart_roguelike", "Assets/Mods/xiastart_roguelike/Maps/GameMaps", false);
        CollectScenes(sceneEntries, "xiastart_roguelike", "Assets/Mods/xiastart_roguelike/Maps/BattlesMaps", true);

        var exportedSkyboxes = new Dictionary<string, string>(StringComparer.Ordinal);
        int count = 0;

        foreach (var entry in sceneEntries)
        {
            if (opts.ModFilters.Count > 0 && !opts.ModFilters.Contains(entry.modKey))
            {
                continue;
            }
            if (opts.SkipBattleScenes && entry.isBattle)
            {
                continue;
            }
            if (opts.BattleOnly && !entry.isBattle)
            {
                continue;
            }
            if (opts.OnlyFilters.Count > 0 && !opts.OnlyFilters.Contains(entry.sceneName) && !opts.OnlyFilters.Contains($"{entry.modKey}/{entry.sceneName}"))
            {
                continue;
            }

            string outSceneDir = Path.Combine(opts.OutDir, "scenes", entry.modKey);
            Directory.CreateDirectory(outSceneDir);
            string glbPath = Path.Combine(outSceneDir, entry.sceneName + ".glb");
            string metaPath = Path.Combine(outSceneDir, entry.sceneName + ".meta.json");

            if (opts.SkipExisting && File.Exists(metaPath) && (opts.MetaOnly || File.Exists(glbPath)))
            {
                continue;
            }

            try
            {
                ExportSingleScene(entry.unityPath, entry.sceneName, entry.modKey, entry.isBattle, opts.MetaOnly, opts.OutDir, glbPath, metaPath, exportedSkyboxes, opts.CaptureRefsDir);
                count++;
            }
            catch (Exception ex)
            {
                Debug.LogError($"[Jyx3Exporter] Failed scene {entry.unityPath}: {ex.Message}\n{ex.StackTrace}");
            }
        }

        Debug.Log($"[Jyx3Exporter] Exported {count} scenes cleanly.");
    }

    private static void CollectScenes(
        List<(string modKey, string unityPath, string sceneName, bool isBattle)> list,
        string modKey,
        string dirPath,
        bool isBattle)
    {
        if (!Directory.Exists(dirPath)) return;
        foreach (var file in Directory.GetFiles(dirPath, "*.unity", SearchOption.TopDirectoryOnly).OrderBy(f => f))
        {
            string sceneName = Path.GetFileNameWithoutExtension(file);
            // Skip sample/temp editor-only scenes in JYX2 GameMaps that aren't part of MapConfig/BattleConfig
            if (sceneName.Equals("TestLight", StringComparison.OrdinalIgnoreCase) ||
                sceneName.Equals("0_BigMap", StringComparison.OrdinalIgnoreCase) ||
                sceneName.Equals("0_BigMap_2", StringComparison.OrdinalIgnoreCase) ||
                sceneName.Equals("BattleSample_Hufeiju", StringComparison.OrdinalIgnoreCase) ||
                sceneName.Equals("BattleSampleNew", StringComparison.OrdinalIgnoreCase) ||
                sceneName.Equals("BattleScene_hufeiju", StringComparison.OrdinalIgnoreCase) ||
                sceneName.Equals("AllRoles", StringComparison.OrdinalIgnoreCase))
            {
                continue;
            }
            list.Add((modKey, file.Replace('\\', '/'), sceneName, isBattle));
        }
    }

    private static void ExportSingleScene(
        string unityPath,
        string sceneName,
        string modKey,
        bool isBattle,
        bool metaOnly,
        string outDir,
        string glbPath,
        string metaPath,
        Dictionary<string, string> exportedSkyboxes,
        string captureRefsDir)
    {
        bool isWorldMap = sceneName.IndexOf("daditu", StringComparison.OrdinalIgnoreCase) >= 0;
        Debug.Log($"[Jyx3Exporter] Exporting scene [{modKey}] {sceneName}{(metaOnly ? " (metaOnly)" : "")} ...");

        Scene scene = EditorSceneManager.OpenScene(unityPath, OpenSceneMode.Single);
        var globalCfg = LoadGlobalConfig();

        Vector3 bMin = new Vector3(float.MaxValue, float.MaxValue, float.MaxValue);
        Vector3 bMax = new Vector3(float.MinValue, float.MinValue, float.MinValue);

        var gameEvents = UnityEngine.Object.FindObjectsOfType<GameEvent>(true);
        var teleportors = UnityEngine.Object.FindObjectsOfType<MapTeleportor>(true);

        string terrainSplatJson = "null";
        var terrains = UnityEngine.Object.FindObjectsOfType<Terrain>(false);

        if (metaOnly)
        {
            foreach (var terrain in terrains)
            {
                if (terrain != null && terrain.enabled && terrain.terrainData != null)
                {
                    var td = terrain.terrainData;
                    var tb = new Bounds(terrain.transform.position + td.size * 0.5f, td.size);
                    UpdateConvertedBounds(tb, ref bMin, ref bMax);
                    string splat = ExportTerrainSplatData(td, outDir, modKey, sceneName);
                    if (splat != "null") terrainSplatJson = splat;
                }
            }
            foreach (var r in UnityEngine.Object.FindObjectsOfType<Renderer>(false))
            {
                if (r == null || !r.enabled) continue;
                if (r.GetComponent<Terrain>() != null) continue;
                UpdateConvertedBounds(r.bounds, ref bMin, ref bMax);
            }
        }
        else
        {
            var gltf = new GltfBufferWriter
            {
                IsWorldMap = isWorldMap,
                MaxTextureRes = 1024,
            };

            // Identify all GameEvent targets + inactive Level/NPC, Level/Dynamic, Level/GasWalls, FixWithGameRuntime & MapChest subtrees
            var eventTargetSet = new HashSet<GameObject>();
            var keepInactiveTransforms = new HashSet<Transform>();
            Action<Transform> addSubtreeToKeep = (tr) =>
            {
                if (tr == null) return;
                foreach (var child in tr.GetComponentsInChildren<Transform>(true))
                {
                    keepInactiveTransforms.Add(child);
                }
            };

            foreach (var ge in gameEvents)
            {
                if (ge.m_EventTargets != null)
                {
                    foreach (var t in ge.m_EventTargets)
                    {
                        if (t != null)
                        {
                            eventTargetSet.Add(t);
                            addSubtreeToKeep(t.transform);
                        }
                    }
                }
            }
            foreach (var tp in teleportors)
            {
                if (tp.m_EventTargets != null)
                {
                    foreach (var t in tp.m_EventTargets)
                    {
                        if (t != null)
                        {
                            eventTargetSet.Add(t);
                            addSubtreeToKeep(t.transform);
                        }
                    }
                }
            }

            var levelGo = GameObject.Find("Level");
            if (levelGo != null)
            {
                foreach (var folderName in new[] { "NPC", "Dynamic", "GasWalls", "Bake/Static/stone" })
                {
                    var sub = levelGo.transform.Find(folderName);
                    if (sub != null) addSubtreeToKeep(sub);
                }
                // Also keep any inactive Level/... node referenced by Lua jyx2_ReplaceSceneObject calls.
                var luaDir = Path.Combine(Application.dataPath, "Mods", "JYX2", "Lua");
                if (Directory.Exists(luaDir))
                {
                    var replaceRe = new System.Text.RegularExpressions.Regex(@"jyx2_ReplaceSceneObject\s*\([^,]*,\s*""([^""]+)""");
                    foreach (var luaFile in Directory.GetFiles(luaDir, "ka*.lua"))
                    {
                        var text = File.ReadAllText(luaFile);
                        foreach (System.Text.RegularExpressions.Match m in replaceRe.Matches(text))
                        {
                            var relPath = m.Groups[1].Value.Trim();
                            if (string.IsNullOrEmpty(relPath)) continue;
                            if (relPath.StartsWith("Level/")) relPath = relPath.Substring("Level/".Length);
                            var sub = levelGo.transform.Find(relPath);
                            if (sub != null) addSubtreeToKeep(sub);
                        }
                    }
                }
            }
            foreach (var fw in UnityEngine.Object.FindObjectsOfType<FixWithGameRuntime>(true))
            {
                addSubtreeToKeep(fw.transform);
            }
            foreach (var mc in UnityEngine.Object.FindObjectsOfType<MapChest>(true))
            {
                addSubtreeToKeep(mc.transform);
            }

            // Export Terrains first
            foreach (var terrain in terrains)
            {
                if (terrain != null && terrain.enabled)
                {
                    string splat = ExportTerrain(gltf, terrain, isWorldMap, outDir, modKey, sceneName, ref bMin, ref bMax);
                    if (splat != "null") terrainSplatJson = splat;
                }
            }

            // Export Scene Hierarchy (all active renderers + inactive event/NPC/dynamic targets + live skinned NPC animations)
            foreach (var rootGo in scene.GetRootGameObjects())
            {
                int nodeIdx = ExportSceneTransformRecursive(gltf, rootGo.transform, eventTargetSet, keepInactiveTransforms, isBattle, isWorldMap, globalCfg, ref bMin, ref bMax);
                if (nodeIdx >= 0)
                {
                    gltf.RootNodes.Add(nodeIdx);
                }
            }

            gltf.WriteGlb(glbPath);
        }

        // Export Skybox cubemap
        string skyboxBaseUrl = ExportSkyboxIfAny(RenderSettings.skybox, outDir, exportedSkyboxes);

        // Write <sceneName>.meta.json
        WriteSceneMetaJson(metaPath, sceneName, isWorldMap, isBattle, skyboxBaseUrl, terrainSplatJson, bMin, bMax, gameEvents, teleportors, globalCfg);

        // Optional: capture real Unity camera screenshot for 1:1 visual comparison (never modifies/saves scene)
        if (!string.IsNullOrEmpty(captureRefsDir) && modKey == "jyx2")
        {
            CaptureUnityReferenceScreenshot(sceneName, isWorldMap, captureRefsDir, globalCfg);
        }
    }

    private static bool ShouldSkipTransform(Transform t, bool isBattle, bool isWorldMap, HashSet<Transform> keepInactiveTransforms)
    {
        if (SkippedNodeNames.Contains(t.name)) return true;
        if (!isWorldMap && t.name.Equals("PlayerBoat", StringComparison.OrdinalIgnoreCase)) return true;
        if (t.GetComponent<Terrain>() != null) return true; // Handled separately
        if (t.GetComponent<Camera>() != null) return true;
        if (t.GetComponent<Canvas>() != null) return true;
        if (t.GetComponent<BattleboxManager>() != null) return true;

        bool keepInactive = keepInactiveTransforms.Contains(t);
        if (!t.gameObject.activeInHierarchy && !keepInactive)
        {
            return true;
        }
        return false;
    }

    private static bool IsSkyboxOnlyRenderer(MeshRenderer mr)
    {
        var mats = mr.sharedMaterials;
        if (mats == null || mats.Length == 0) return false;
        bool sawAny = false;
        foreach (var m in mats)
        {
            if (m == null) continue;
            sawAny = true;
            bool isSky = string.Equals(m.name, "Default-Skybox", StringComparison.OrdinalIgnoreCase) ||
                         (m.shader != null && m.shader.name.StartsWith("Skybox/", StringComparison.OrdinalIgnoreCase));
            if (!isSky) return false;
        }
        return sawAny;
    }

    private static bool HasExportableDescendant(Transform t, bool isBattle, bool isWorldMap, HashSet<GameObject> eventTargetSet, HashSet<Transform> keepInactiveTransforms)
    {
        if (ShouldSkipTransform(t, isBattle, isWorldMap, keepInactiveTransforms)) return false;

        var mf = t.GetComponent<MeshFilter>();
        var mr = t.GetComponent<MeshRenderer>();
        bool isInvisibleHelperCollider = (t.GetComponent<GameEvent>() != null || t.GetComponent<MapTeleportor>() != null) && !eventTargetSet.Contains(t.gameObject);
        if (mf != null && mr != null && mr.enabled && mf.sharedMesh != null && !isInvisibleHelperCollider && !IsSkyboxOnlyRenderer(mr))
        {
            return true;
        }

        var smr = t.GetComponent<SkinnedMeshRenderer>();
        if (smr != null && smr.enabled && smr.sharedMesh != null)
        {
            return true;
        }

        var sr = t.GetComponent<SpriteRenderer>();
        if (sr != null && sr.enabled && sr.sprite != null && sr.sprite.texture != null)
        {
            return true;
        }

        for (int i = 0; i < t.childCount; i++)
        {
            if (HasExportableDescendant(t.GetChild(i), isBattle, isWorldMap, eventTargetSet, keepInactiveTransforms)) return true;
        }
        return false;
    }

    private static int ExportSceneTransformRecursive(
        GltfBufferWriter gltf,
        Transform t,
        HashSet<GameObject> eventTargetSet,
        HashSet<Transform> keepInactiveTransforms,
        bool isBattle,
        bool isWorldMap,
        GlobalAssetConfig globalCfg,
        ref Vector3 bMin,
        ref Vector3 bMax)
    {
        if (!HasExportableDescendant(t, isBattle, isWorldMap, eventTargetSet, keepInactiveTransforms)) return -1;

        // If this transform has an Animator and valid skinned character sub-hierarchy, export as live animated NPC (zero T-pose!)
        var anim = t.GetComponent<Animator>();
        if (anim != null && ShouldExportAsAnimatedNpc(t, anim))
        {
            return ExportAnimatedSceneNpc(gltf, t, anim, globalCfg, ref bMin, ref bMax);
        }

        var childNodes = new List<int>();
        for (int i = 0; i < t.childCount; i++)
        {
            int c = ExportSceneTransformRecursive(gltf, t.GetChild(i), eventTargetSet, keepInactiveTransforms, isBattle, isWorldMap, globalCfg, ref bMin, ref bMax);
            if (c >= 0) childNodes.Add(c);
        }

        int meshIdx = -1;
        bool isInvisibleHelperCollider = (t.GetComponent<GameEvent>() != null || t.GetComponent<MapTeleportor>() != null) && !eventTargetSet.Contains(t.gameObject);

        if (!isInvisibleHelperCollider)
        {
            var mf = t.GetComponent<MeshFilter>();
            var mr = t.GetComponent<MeshRenderer>();
            if (mf != null && mr != null && mr.enabled && mf.sharedMesh != null && !IsSkyboxOnlyRenderer(mr))
            {
                meshIdx = AddMeshToGltf(gltf, mf.sharedMesh, mr.sharedMaterials, false, out bool ok);
                if (ok && meshIdx >= 0)
                {
                    var b = mr.bounds;
                    UpdateConvertedBounds(b, ref bMin, ref bMax);
                }
            }
            else
            {
                var smr = t.GetComponent<SkinnedMeshRenderer>();
                if (smr != null && smr.enabled && smr.sharedMesh != null)
                {
                    var baked = new Mesh { name = smr.sharedMesh.name + "_Baked" };
                    smr.BakeMesh(baked);
                    meshIdx = AddMeshToGltf(gltf, baked, smr.sharedMaterials, false, out bool ok);
                    if (ok && meshIdx >= 0)
                    {
                        UpdateConvertedBounds(smr.bounds, ref bMin, ref bMax);
                    }
                    UnityEngine.Object.DestroyImmediate(baked);
                }
                else
                {
                    var sr = t.GetComponent<SpriteRenderer>();
                    if (sr != null && sr.enabled && sr.sprite != null && sr.sprite.texture != null)
                    {
                        meshIdx = ExportSpriteRendererToGltf(gltf, sr, ref bMin, ref bMax);
                    }
                }
            }
        }

        if (meshIdx < 0 && childNodes.Count == 0) return -1;

        string extras = null;
        if (!t.gameObject.activeInHierarchy)
        {
            extras = "{\"hiddenByDefault\":true}";
        }

        return gltf.AddNode(
            t.name,
            ToGltfPos(t.localPosition),
            ToGltfRot(t.localRotation),
            t.localScale,
            meshIdx: meshIdx,
            children: childNodes,
            extrasJson: extras);
    }

    private static int ExportSpriteRendererToGltf(
        GltfBufferWriter gltf,
        SpriteRenderer sr,
        ref Vector3 bMin,
        ref Vector3 bMax)
    {
        var sp = sr.sprite;
        if (sp == null || sp.texture == null) return -1;
        var sVerts = sp.vertices;
        var sTris = sp.triangles;
        var sUvs = sp.uv;
        if (sVerts == null || sVerts.Length == 0 || sTris == null || sTris.Length < 3) return -1;

        var gVerts = new Vector3[sVerts.Length];
        var gNorms = new Vector3[sVerts.Length];
        var gUvs = new Vector2[sVerts.Length];
        float fx = sr.flipX ? -1f : 1f;
        float fy = sr.flipY ? -1f : 1f;
        for (int i = 0; i < sVerts.Length; i++)
        {
            gVerts[i] = ToGltfPos(new Vector3(sVerts[i].x * fx, sVerts[i].y * fy, 0f));
            gNorms[i] = Vector3.back;
            Vector2 uv = (sUvs != null && i < sUvs.Length) ? sUvs[i] : Vector2.zero;
            gUvs[i] = new Vector2(uv.x, 1f - uv.y);
        }
        var trisInt = new int[sTris.Length];
        for (int i = 0; i < sTris.Length; i++) trisInt[i] = sTris[i];
        // Flip winding for diag(-1,1,1)
        for (int i = 0; i + 2 < trisInt.Length; i += 3)
        {
            int tmp = trisInt[i + 1];
            trisInt[i + 1] = trisInt[i + 2];
            trisInt[i + 2] = tmp;
        }

        int texIdx = gltf.AddUnityTexture(sp.texture, preserveAlpha: true, out _);
        int matIdx = gltf.AddPbrMaterialWithTexture(
            "Sprite_" + sp.name,
            texIdx,
            roughness: 0.92f,
            factor: new[] { sr.color.r, sr.color.g, sr.color.b, sr.color.a },
            extrasJson: "{\"jyx2Shader\":\"scenesuf\"}");
        gltf.Materials[matIdx] = InjectFieldIntoJsonObj(gltf.Materials[matIdx], "\"alphaMode\":\"BLEND\",\"doubleSided\":true");

        int posAcc = gltf.AddVec3Accessor(gVerts);
        int normAcc = gltf.AddVec3Accessor(gNorms);
        int uvAcc = gltf.AddVec2Accessor(gUvs);
        int flippedIdxAcc = gltf.AddUInt32IndicesAccessor(trisInt);
        int gMeshIdx = gltf.Meshes.Count;
        gltf.Meshes.Add($"{{\"primitives\":[{{\"attributes\":{{\"POSITION\":{posAcc},\"NORMAL\":{normAcc},\"TEXCOORD_0\":{uvAcc}}},\"indices\":{flippedIdxAcc},\"material\":{matIdx}}}]}}");
        UpdateConvertedBounds(sr.bounds, ref bMin, ref bMax);
        return gMeshIdx;
    }

    private static bool ShouldExportAsAnimatedNpc(Transform t, Animator anim)
    {
        var smrs = t.GetComponentsInChildren<SkinnedMeshRenderer>(true);
        foreach (var smr in smrs)
        {
            if (smr != null && smr.enabled && smr.sharedMesh != null && smr.bones != null && smr.bones.Length > 0)
            {
                return true;
            }
        }
        return false;
    }

    private static AnimationClip ResolveNpcDefaultClip(Transform t, Animator anim, GlobalAssetConfig globalCfg)
    {
        if (anim.runtimeAnimatorController is AnimatorController ac && ac.layers != null && ac.layers.Length > 0)
        {
            var sm = ac.layers[0].stateMachine;
            if (sm != null && sm.defaultState != null && sm.defaultState.motion != null)
            {
                var c = ExtractFirstClipFromMotion(sm.defaultState.motion);
                if (c != null) return c;
            }
        }
        if (anim.runtimeAnimatorController != null && anim.runtimeAnimatorController.animationClips != null && anim.runtimeAnimatorController.animationClips.Length > 0)
        {
            foreach (var c in anim.runtimeAnimatorController.animationClips)
            {
                if (c != null) return c;
            }
        }

        // Check character-specific Stand clip if controller is null (e.g. WeixiaobaoStand.anim)
        string rawName = t.name;
        string cleanName = new string(rawName.TakeWhile(ch => !char.IsDigit(ch)).ToArray()).Trim();
        var guids = AssetDatabase.FindAssets("t:AnimationClip", new[] { "Assets/BuildSource/Animations" });
        foreach (var g in guids)
        {
            string p = AssetDatabase.GUIDToAssetPath(g);
            string fn = Path.GetFileNameWithoutExtension(p);
            if (!string.IsNullOrEmpty(cleanName) &&
                (fn.Equals(cleanName + "Stand", StringComparison.OrdinalIgnoreCase) ||
                 fn.Equals("WeixiaobaoStand", StringComparison.OrdinalIgnoreCase) && cleanName.Contains("韦小宝")))
            {
                var c = AssetDatabase.LoadAssetAtPath<AnimationClip>(p);
                if (c != null) return c;
            }
        }

        return globalCfg != null && globalCfg.defaultIdleClip != null
            ? globalCfg.defaultIdleClip
            : AssetDatabase.LoadAssetAtPath<AnimationClip>("Assets/BuildSource/Animations/主角动作/Mainrolestand_loop.anim");
    }

    private static AnimationClip ExtractFirstClipFromMotion(Motion motion)
    {
        if (motion is AnimationClip ac) return ac;
        if (motion is BlendTree bt && bt.children != null)
        {
            foreach (var ch in bt.children)
            {
                var nested = ExtractFirstClipFromMotion(ch.motion);
                if (nested != null) return nested;
            }
        }
        return null;
    }

    private static int ExportAnimatedSceneNpc(
        GltfBufferWriter gltf,
        Transform rootTf,
        Animator anim,
        GlobalAssetConfig globalCfg,
        ref Vector3 bMin,
        ref Vector3 bMax)
    {
        var tfToNode = new Dictionary<Transform, int>();
        var boneList = new List<Transform>();
        int rootNodeIdx = BuildNodeHierarchyWithPose(
            gltf,
            rootTf,
            tfToNode,
            boneList,
            ToGltfPos(rootTf.localPosition),
            ToGltfRot(rootTf.localRotation),
            rootTf.localScale);

        var extraChildNodes = new List<int>();
        var smrs = rootTf.GetComponentsInChildren<SkinnedMeshRenderer>(true);
        foreach (var smr in smrs)
        {
            if (smr == null || !smr.enabled || smr.sharedMesh == null) continue;
            int meshIdx = AddMeshToGltf(gltf, smr.sharedMesh, smr.sharedMaterials, isSkinned: true, out bool ok);
            if (!ok || meshIdx < 0) continue;
            UpdateConvertedBounds(smr.bounds, ref bMin, ref bMax);

            int skinIdx = BuildSkinForSmr(gltf, smr, tfToNode, fallbackNodeIdx: rootNodeIdx);
            int smrNode = gltf.AddNode(
                smr.name + "_Skin",
                Vector3.zero,
                Quaternion.identity,
                Vector3.one,
                meshIdx: meshIdx,
                skinIdx: skinIdx);
            extraChildNodes.Add(smrNode);
        }

        // Static child props/weapons attached to bones
        foreach (var mf in rootTf.GetComponentsInChildren<MeshFilter>(false))
        {
            var mr = mf.GetComponent<MeshRenderer>();
            if (mr == null || !mr.enabled || mf.sharedMesh == null) continue;
            if (!tfToNode.TryGetValue(mf.transform, out int ownerNode)) continue;
            int meshIdx = AddMeshToGltf(gltf, mf.sharedMesh, mr.sharedMaterials, false, out bool ok);
            if (ok && meshIdx >= 0)
            {
                gltf.Nodes[ownerNode] = InjectFieldIntoJsonObj(gltf.Nodes[ownerNode], $"\"mesh\":{meshIdx}");
                UpdateConvertedBounds(mr.bounds, ref bMin, ref bMax);
            }
        }

        if (extraChildNodes.Count > 0)
        {
            gltf.Nodes[rootNodeIdx] = AppendChildrenToNodeJson(gltf.Nodes[rootNodeIdx], extraChildNodes);
        }
        if (!rootTf.gameObject.activeInHierarchy)
        {
            gltf.Nodes[rootNodeIdx] = InjectFieldIntoJsonObj(gltf.Nodes[rootNodeIdx], "\"extras\":{\"hiddenByDefault\":true}");
        }

        var clip = ResolveNpcDefaultClip(rootTf, anim, globalCfg);
        if (clip != null)
        {
            SampleAndAddAnimation(
                gltf,
                rootTf.gameObject,
                boneList,
                tfToNode,
                $"npc_{rootNodeIdx}_{clip.name}",
                clip,
                targetFps: 12,
                maxFrames: 28);
        }

        return rootNodeIdx;
    }

    private static int BuildSkinForSmr(
        GltfBufferWriter gltf,
        SkinnedMeshRenderer smr,
        Dictionary<Transform, int> tfToNode,
        int fallbackNodeIdx)
    {
        var bones = smr.bones;
        var bindPoses = smr.sharedMesh.bindposes;
        if (bones == null || bones.Length == 0 || bindPoses == null || bindPoses.Length != bones.Length)
        {
            return -1;
        }
        var jointIndices = new List<int>();
        var ibms = new float[bones.Length * 16];
        for (int b = 0; b < bones.Length; b++)
        {
            var bt = bones[b];
            int jNode = (bt != null && tfToNode.TryGetValue(bt, out int found)) ? found : fallbackNodeIdx;
            jointIndices.Add(jNode);
            var ibm = MatrixToGltfIbm(bindPoses[b]);
            Array.Copy(ibm, 0, ibms, b * 16, 16);
        }
        int ibmAcc = gltf.AddMat4ArrayAccessor(ibms);
        int skinIdx = gltf.Skins.Count;
        gltf.Skins.Add($"{{\"inverseBindMatrices\":{ibmAcc},\"joints\":[{string.Join(",", jointIndices)}]}}");
        return skinIdx;
    }

    private static string AppendChildrenToNodeJson(string nodeJson, List<int> newChildren)
    {
        if (newChildren == null || newChildren.Count == 0) return nodeJson;
        const string marker = "\"children\":[";
        int idx = nodeJson.IndexOf(marker, StringComparison.Ordinal);
        string added = string.Join(",", newChildren);
        if (idx >= 0)
        {
            int insertAt = idx + marker.Length;
            return nodeJson.Substring(0, insertAt) + added + "," + nodeJson.Substring(insertAt);
        }
        return InjectFieldIntoJsonObj(nodeJson, $"\"children\":[{added}]");
    }

    private static void UpdateConvertedBounds(Bounds b, ref Vector3 bMin, ref Vector3 bMax)
    {
        if (b.size.sqrMagnitude <= 1e-6f) return;
        Vector3 c0 = ToGltfPos(b.min);
        Vector3 c1 = ToGltfPos(b.max);
        Vector3 realMin = new Vector3(Mathf.Min(c0.x, c1.x), Mathf.Min(c0.y, c1.y), Mathf.Min(c0.z, c1.z));
        Vector3 realMax = new Vector3(Mathf.Max(c0.x, c1.x), Mathf.Max(c0.y, c1.y), Mathf.Max(c0.z, c1.z));
        bMin = Vector3.Min(bMin, realMin);
        bMax = Vector3.Max(bMax, realMax);
    }

    private static Vector3 GetSceneCameraOffset(bool isWorldMap, GlobalAssetConfig globalCfg, out float fov, out float playerScale, out float playerSpeed)
    {
        fov = 50f;
        playerScale = 1f;
        playerSpeed = 7.5f;

        if (Camera.main != null && Camera.main.fieldOfView > 10f)
        {
            fov = Camera.main.fieldOfView;
        }

        var playerGo = GameObject.Find("Player");
        if (playerGo != null)
        {
            playerScale = Mathf.Clamp(playerGo.transform.localScale.x, 0.3f, 3f);
            var nma = playerGo.GetComponent<NavMeshAgent>();
            if (nma != null && nma.speed > 0.1f) playerSpeed = nma.speed;
        }

        Vector3 unityOffset = isWorldMap
            ? new Vector3(7f, 9.561f, 8f)
            : (globalCfg != null && globalCfg.defaultVcamOffset != Vector3.zero ? globalCfg.defaultVcamOffset : new Vector3(7f, 10f, 8f));

        // Read CM vcam1 CinemachineTransposer.m_FollowOffset if present in scene
        var vcamGo = GameObject.Find("CameraGroup/CM vcam1");
        if (vcamGo != null)
        {
            foreach (var mb in vcamGo.GetComponentsInChildren<MonoBehaviour>(true))
            {
                if (mb == null) continue;
                var f = mb.GetType().GetField("m_FollowOffset", BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.Instance);
                if (f != null && f.FieldType == typeof(Vector3))
                {
                    var v = (Vector3)f.GetValue(mb);
                    if (v.sqrMagnitude > 0.1f)
                    {
                        // LevelMaster overrides non-worldmap to defaultVcamOffset unless ModConfig overrides; on worldmap keep CM vcam1 offset directly
                        if (isWorldMap) unityOffset = v;
                    }
                    break;
                }
            }
        }

        return ToGltfPos(unityOffset);
    }

    private static void WriteSceneMetaJson(
        string metaPath,
        string sceneName,
        bool isWorldMap,
        bool isBattle,
        string skyboxBaseUrl,
        string terrainSplatJson,
        Vector3 bMin,
        Vector3 bMax,
        GameEvent[] gameEvents,
        MapTeleportor[] teleportors,
        GlobalAssetConfig globalCfg)
    {
        if (bMin.x > bMax.x)
        {
            bMin = new Vector3(-25, 0, -25);
            bMax = new Vector3(25, 10, 25);
        }

        var sb = new StringBuilder();
        sb.Append("{\n");
        sb.Append($"  \"sceneName\": {EscJson(sceneName)},\n");
        sb.Append($"  \"isWorldMap\": {(isWorldMap ? "true" : "false")},\n");
        sb.Append($"  \"isBattle\": {(isBattle ? "true" : "false")},\n");
        sb.Append($"  \"bounds\": {{\"min\": {Vec3Json(bMin)}, \"max\": {Vec3Json(bMax)}}},\n");
        sb.Append($"  \"skybox\": {(string.IsNullOrEmpty(skyboxBaseUrl) ? "null" : $"{{\"baseUrl\": {EscJson(skyboxBaseUrl)}}}")},\n");
        sb.Append($"  \"terrainSplat\": {(string.IsNullOrEmpty(terrainSplatJson) ? "null" : terrainSplatJson)},\n");

        // Ambient & Fog
        Color skyCol = RenderSettings.ambientSkyColor;
        Color eqCol = RenderSettings.ambientEquatorColor;
        Color grCol = RenderSettings.ambientGroundColor;
        sb.Append($"  \"ambient\": {{\"sky\": {ColorJson(skyCol)}, \"equator\": {ColorJson(eqCol)}, \"ground\": {ColorJson(grCol)}, \"intensity\": {F(RenderSettings.ambientIntensity)}, \"mode\": {(int)RenderSettings.ambientMode}}},\n");
        sb.Append($"  \"fog\": {{\"enabled\": {(RenderSettings.fog ? "true" : "false")}, \"color\": {ColorJson(RenderSettings.fogColor)}, \"density\": {F(RenderSettings.fogDensity)}, \"start\": {F(RenderSettings.fogStartDistance)}, \"end\": {F(RenderSettings.fogEndDistance)}}},\n");

        // Lights
        var lights = UnityEngine.Object.FindObjectsOfType<Light>(false);
        sb.Append("  \"lights\": [\n");
        for (int i = 0; i < lights.Length; i++)
        {
            var l = lights[i];
            Vector3 lp = ToGltfPos(l.transform.position);
            Vector3 ld = ToGltfNormal(l.transform.forward);
            bool castShadows = l.shadows != LightShadows.None;
            sb.Append("    {");
            sb.Append($"\"type\": {EscJson(l.type.ToString().ToLowerInvariant())}, ");
            sb.Append($"\"color\": {ColorJson(l.color)}, ");
            sb.Append($"\"intensity\": {F(l.intensity)}, ");
            sb.Append($"\"range\": {F(l.range)}, ");
            sb.Append($"\"castShadows\": {(castShadows ? "true" : "false")}, ");
            sb.Append($"\"shadowStrength\": {F(l.shadowStrength)}, ");
            sb.Append($"\"position\": {Vec3Json(lp)}, ");
            sb.Append($"\"direction\": {Vec3Json(ld)}");
            sb.Append("}");
            if (i < lights.Length - 1) sb.Append(',');
            sb.Append('\n');
        }
        sb.Append("  ],\n");

        // Camera offset & player params
        Vector3 camOffset = GetSceneCameraOffset(isWorldMap, globalCfg, out float camFov, out float playerScale, out float playerSpeed);
        sb.Append($"  \"camera\": {{\"offset\": {Vec3Json(camOffset)}, \"fov\": {F(camFov)}}},\n");
        sb.Append($"  \"playerScale\": {F(playerScale)},\n");
        sb.Append($"  \"playerSpeed\": {F(playerSpeed)},\n");

        // Spawns from Level/Triggers/*
        var spawnsJson = new List<string>();
        var triggersRoot = GameObject.Find("Level/Triggers");
        if (triggersRoot != null)
        {
            foreach (Transform ch in triggersRoot.transform)
            {
                Vector3 sp = ToGltfPos(ch.position);
                // Convert Unity eulerY to Three.js rotation.y (-unityRotY + Math.PI or flipped sign)
                float rotYRad = -ch.eulerAngles.y * Mathf.Deg2Rad;
                spawnsJson.Add($"    {{\"name\": {EscJson(ch.name)}, \"x\": {F(sp.x)}, \"y\": {F(sp.y)}, \"z\": {F(sp.z)}, \"rotY\": {F(rotYRad)}}}");
            }
        }
        sb.Append($"  \"spawns\": [\n{string.Join(",\n", spawnsJson)}\n  ],\n");

        // Portals from MapTeleportor
        var portalsJson = new List<string>();
        foreach (var tp in teleportors.OrderBy(t => t.name))
        {
            Vector3 pp = ToGltfPos(tp.transform.position);
            float rad = 2.4f;
            var bc = tp.GetComponent<BoxCollider>();
            if (bc != null) rad = Mathf.Clamp(Mathf.Max(bc.size.x * tp.transform.lossyScale.x, bc.size.z * tp.transform.lossyScale.z) * 0.55f, 1.5f, 8f);
            var sc = tp.GetComponent<SphereCollider>();
            if (sc != null) rad = Mathf.Clamp(sc.radius * Mathf.Max(tp.transform.lossyScale.x, tp.transform.lossyScale.z), 1.5f, 8f);

            var targetNames = new List<string>();
            var targetPaths = new List<string>();
            if (tp.m_EventTargets != null)
            {
                foreach (var tgt in tp.m_EventTargets)
                {
                    if (tgt != null)
                    {
                        targetNames.Add(EscJson(tgt.name));
                        targetPaths.Add(EscJson(GetTransformPath(tgt.transform)));
                    }
                }
            }

            portalsJson.Add(
                $"    {{\"name\": {EscJson(tp.gameObject.name)}, \"label\": {EscJson(tp.ButtonText ?? "")}, \"transportTriggerName\": {EscJson(tp.TransportTriggerName ?? "")}, \"extraCommand\": {EscJson(tp.ExtraCommand ?? "")}, \"x\": {F(pp.x)}, \"y\": {F(pp.y)}, \"z\": {F(pp.z)}, \"radius\": {F(rad)}, \"targetNodeNames\": [{string.Join(",", targetNames)}], \"targetNodePaths\": [{string.Join(",", targetPaths)}]}}"
            );
        }
        sb.Append($"  \"portals\": [\n{string.Join(",\n", portalsJson)}\n  ],\n");

        // GameEvents
        var eventsJson = new List<string>();
        foreach (var ge in gameEvents.OrderBy(g => g.gameObject.name))
        {
            Vector3 ep = ToGltfPos(ge.transform.position);
            int evIndex = -1;
            int.TryParse(ge.gameObject.name, out evIndex);

            float rad = 2.6f;
            string halfExtentsJson = "";
            var bc = ge.GetComponent<BoxCollider>();
            if (bc != null)
            {
                float sx = bc.size.x * Mathf.Abs(ge.transform.lossyScale.x);
                float sz = bc.size.z * Mathf.Abs(ge.transform.lossyScale.z);
                rad = Mathf.Clamp(Mathf.Max(sx, sz) * 0.65f, 1.6f, 8f);
                if (sx > 0.01f && sz > 0.01f)
                {
                    halfExtentsJson = $", \"halfExtents\": {{\"x\": {F(sx * 0.5f)}, \"z\": {F(sz * 0.5f)}}}";
                }
            }

            var targetPaths = new List<string>();
            if (ge.m_EventTargets != null)
            {
                foreach (var tgt in ge.m_EventTargets)
                {
                    if (tgt != null) targetPaths.Add(EscJson(GetTransformPath(tgt.transform)));
                }
            }

            eventsJson.Add(
                $"    {{\"name\": {EscJson(ge.gameObject.name)}, \"eventIndex\": {evIndex}, \"x\": {F(ep.x)}, \"y\": {F(ep.y)}, \"z\": {F(ep.z)}, \"radius\": {F(rad)}{halfExtentsJson}, \"interactiveEventId\": {EscJson(ge.m_InteractiveEventId ?? "-1")}, \"useItemEventId\": {EscJson(ge.m_UseItemEventId ?? "-1")}, \"enterEventId\": {EscJson(ge.m_EnterEventId ?? "-1")}, \"targetNodePaths\": [{string.Join(",", targetPaths)}]}}"
            );
        }
        sb.Append($"  \"events\": [\n{string.Join(",\n", eventsJson)}\n  ],\n");

        // MapChests (persistent chest ID, displayType, prefabKey, lock state)
        var chestsJson = new List<string>();
        foreach (var mc in UnityEngine.Object.FindObjectsOfType<MapChest>(true).OrderBy(c => GetTransformPath(c.transform)))
        {
            Vector3 cp = ToGltfPos(mc.transform.position);
            string displayStr = mc.displayType == MapChest.MapChestOpenDisplayType.Hide ? "hide" : "setOpened";
            string prefabKey = "";
            var interact = mc.GetComponent<Jyx2.MapChestInteract>();
            if (interact != null && interact.clip != null)
            {
                string clipAssetPath = AssetDatabase.GetAssetPath(interact.clip) ?? "";
                foreach (var k in new[] { "Box_1", "Box_2", "Box_3", "Sark_1", "Sark_3", "Sark_4", "Baoxiang_02" })
                {
                    if (clipAssetPath.IndexOf(k, StringComparison.OrdinalIgnoreCase) >= 0)
                    {
                        prefabKey = k == "Baoxiang_02" ? "Baoxiang_02_Open" : k;
                        break;
                    }
                }
            }
            if (string.IsNullOrEmpty(prefabKey))
            {
                foreach (var k in new[] { "Box_1", "Box_2", "Box_3", "Sark_1", "Sark_3", "Sark_4", "Baoxiang_02" })
                {
                    if (mc.name.IndexOf(k, StringComparison.OrdinalIgnoreCase) >= 0)
                    {
                        prefabKey = k == "Baoxiang_02" ? "Baoxiang_02_Open" : k;
                        break;
                    }
                }
            }
            chestsJson.Add(
                $"    {{\"id\": {EscJson(mc.ID ?? "")}, \"nodePath\": {EscJson(GetTransformPath(mc.transform))}, \"displayType\": {EscJson(displayStr)}, \"prefabKey\": {EscJson(prefabKey)}, \"isLock\": {(mc.isLock ? "true" : "false")}, \"x\": {F(cp.x)}, \"y\": {F(cp.y)}, \"z\": {F(cp.z)}}}"
            );
        }
        sb.Append($"  \"chests\": [\n{string.Join(",\n", chestsJson)}\n  ],\n");

        // FixWithGameRuntime (doors, secret rocks, guards moving on story flags)
        var fixJson = new List<string>();
        foreach (var fw in UnityEngine.Object.FindObjectsOfType<FixWithGameRuntime>(true).OrderBy(f => GetTransformPath(f.transform)))
        {
            if (fw.MoveTo == null || string.IsNullOrEmpty(fw.Flag)) continue;
            Vector3 mp = ToGltfPos(fw.MoveTo.position);
            Quaternion mr = ToGltfRot(fw.MoveTo.rotation);
            Vector3 ms = fw.MoveTo.localScale;
            fixJson.Add(
                $"    {{\"flag\": {EscJson(fw.Flag)}, \"nodePath\": {EscJson(GetTransformPath(fw.transform))}, \"worldPos\": {Vec3Json(mp)}, \"worldRot\": [{F(mr.x)},{F(mr.y)},{F(mr.z)},{F(mr.w)}], \"localScale\": {Vec3Json(ms)}}}"
            );
        }
        sb.Append($"  \"fixObjects\": [\n{string.Join(",\n", fixJson)}\n  ],\n");

        // Dynamic, NavigateObjs & NPC markers (for jyx2_MovePlayer, jyx2_WalkFromTo & embedded NPC coords)
        var markersJson = new List<string>();
        var markerSeen = new HashSet<string>(StringComparer.Ordinal);
        foreach (var rootName in new[] { "Level/Dynamic", "Level/NavigateObjs", "Level/NPC" })
        {
            var rGo = GameObject.Find(rootName);
            if (rGo == null) continue;
            foreach (Transform ch in rGo.GetComponentsInChildren<Transform>(true))
            {
                if (ch == rGo.transform) continue;
                string fullP = GetTransformPath(ch);
                if (!markerSeen.Add(fullP)) continue;
                Vector3 mp = ToGltfPos(ch.position);
                float mRot = -ch.eulerAngles.y * Mathf.Deg2Rad;
                markersJson.Add(
                    $"    {{\"path\": {EscJson(fullP)}, \"name\": {EscJson(ch.name)}, \"x\": {F(mp.x)}, \"y\": {F(mp.y)}, \"z\": {F(mp.z)}, \"rotY\": {F(mRot)}}}"
                );
            }
        }
        sb.Append($"  \"dynamicMarkers\": [\n{string.Join(",\n", markersJson)}\n  ],\n");

        // WorldMap Boat & SecretNav triggers
        if (isWorldMap)
        {
            var boatGo = GameObject.Find("PlayerBoat");
            if (boatGo != null)
            {
                Vector3 bp = ToGltfPos(boatGo.transform.position);
                float bRot = -boatGo.transform.eulerAngles.y * Mathf.Deg2Rad;
                sb.Append($"  \"boatSpawn\": {{\"nodePath\": {EscJson(GetTransformPath(boatGo.transform))}, \"x\": {F(bp.x)}, \"y\": {F(bp.y)}, \"z\": {F(bp.z)}, \"rotY\": {F(bRot)}}},\n");
            }
            else
            {
                sb.Append("  \"boatSpawn\": null,\n");
            }

            var secretJson = new List<string>();
            foreach (var sn in UnityEngine.Object.FindObjectsOfType<SecretNav>(true))
            {
                Vector3 sp = ToGltfPos(sn.transform.position);
                float rad = 2.2f;
                var bc = sn.GetComponent<BoxCollider>();
                if (bc != null) rad = Mathf.Clamp(Mathf.Max(bc.size.x * sn.transform.lossyScale.x, bc.size.z * sn.transform.lossyScale.z) * 0.55f, 1.2f, 8f);
                var sc = sn.GetComponent<SphereCollider>();
                if (sc != null) rad = Mathf.Clamp(sc.radius * Mathf.Max(sn.transform.lossyScale.x, sn.transform.lossyScale.z), 1.2f, 8f);
                secretJson.Add(
                    $"    {{\"path\": {EscJson(GetTransformPath(sn.transform))}, \"isEnterSecret\": {(sn.IsEnterSecret ? "true" : "false")}, \"x\": {F(sp.x)}, \"y\": {F(sp.y)}, \"z\": {F(sp.z)}, \"radius\": {F(rad)}}}"
                );
            }
            sb.Append($"  \"secretNavs\": [\n{string.Join(",\n", secretJson)}\n  ],\n");
        }

        // BattleCells if BattleMap
        var cellsJson = new List<string>();
        var battleBoxesJson = new List<string>();
        var battleSpawnsJson = new List<string>();
        if (isBattle)
        {
            var mgrs = UnityEngine.Object.FindObjectsOfType<BattleboxManager>(true)
                .OrderBy(m => m.name, StringComparer.Ordinal);
            foreach (var mgr in mgrs)
            {
                mgr.InitFromData();
                if (mgr.m_Dataset != null && mgr.m_Dataset.Blocks != null)
                {
                    var boxCells = new List<string>();
                    foreach (var blk in mgr.m_Dataset.Blocks)
                    {
                        if (!blk.IsValid) continue;
                        Vector3 gp = ToGltfPos(new Vector3(blk.WorldPosX, blk.WorldPosY, blk.WorldPosZ));
                        boxCells.Add($"{{\"gx\":{blk.XIndex},\"gz\":{blk.YIndex},\"x\":{F(gp.x)},\"y\":{F(gp.y)},\"z\":{F(gp.z)}}}");
                    }
                    if (boxCells.Count > 0)
                    {
                        if (cellsJson.Count == 0)
                        {
                            cellsJson.AddRange(boxCells);
                        }
                        battleBoxesJson.Add($"{{\"name\":{EscJson(mgr.name)},\"cells\":[{string.Join(",", boxCells)}]}}");
                    }
                }
            }

            // Capture Level/BattlePos grouped spawns + default "0"/"1" team anchors (1:1 with BattleLoader.cs)
            var battlePosGo = GameObject.Find("Level/BattlePos") ?? GameObject.Find("BattlePos");
            if (battlePosGo != null)
            {
                foreach (Transform child in battlePosGo.transform)
                {
                    if (child.name == "0" || child.name == "1")
                    {
                        Vector3 gp = ToGltfPos(child.position);
                        battleSpawnsJson.Add($"{{\"group\":\"default\",\"name\":{EscJson(child.name)},\"x\":{F(gp.x)},\"y\":{F(gp.y)},\"z\":{F(gp.z)}}}");
                    }
                    else
                    {
                        string grpName = child.name;
                        foreach (Transform slot in child)
                        {
                            if (slot.name.StartsWith("1_") || slot.name.StartsWith("0_"))
                            {
                                Vector3 gp = ToGltfPos(slot.position);
                                battleSpawnsJson.Add($"{{\"group\":{EscJson(grpName)},\"name\":{EscJson(slot.name)},\"x\":{F(gp.x)},\"y\":{F(gp.y)},\"z\":{F(gp.z)}}}");
                            }
                        }
                    }
                }
            }
            if (battleSpawnsJson.Count == 0)
            {
                foreach (var go in UnityEngine.Object.FindObjectsOfType<Transform>(true))
                {
                    if (go.name.StartsWith("1_") || go.name.StartsWith("0_"))
                    {
                        string grpName = go.parent != null ? go.parent.name : "default";
                        Vector3 gp = ToGltfPos(go.position);
                        battleSpawnsJson.Add($"{{\"group\":{EscJson(grpName)},\"name\":{EscJson(go.name)},\"x\":{F(gp.x)},\"y\":{F(gp.y)},\"z\":{F(gp.z)}}}");
                    }
                }
            }
        }
        sb.Append($"  \"battleCells\": [{string.Join(",", cellsJson)}],\n");
        sb.Append($"  \"battleBoxes\": [{string.Join(",", battleBoxesJson)}],\n");
        sb.Append($"  \"battleSpawns\": [{string.Join(",", battleSpawnsJson)}],\n");

        // Carving NavMeshObstacles (air walls, GasWalls, dynamic doors)
        var navObsJson = new List<string>();
        foreach (var obs in UnityEngine.Object.FindObjectsOfType<NavMeshObstacle>(true))
        {
            if (obs == null || !obs.enabled || !obs.carving) continue;
            Vector3 wc = ToGltfPos(obs.transform.TransformPoint(obs.center));
            Vector3 halfLocal = obs.shape == NavMeshObstacleShape.Box
                ? obs.size * 0.5f
                : new Vector3(obs.radius, obs.height * 0.5f, obs.radius);
            Vector3 ex = ToGltfPos(obs.transform.TransformVector(new Vector3(halfLocal.x, 0f, 0f)));
            Vector3 ey = ToGltfPos(obs.transform.TransformVector(new Vector3(0f, halfLocal.y, 0f)));
            Vector3 ez = ToGltfPos(obs.transform.TransformVector(new Vector3(0f, 0f, halfLocal.z)));
            float hy = Mathf.Abs(ex.y) + Mathf.Abs(ey.y) + Mathf.Abs(ez.y);
            Vector2 axisX = new Vector2(1f, 0f);
            Vector2 axisZ = new Vector2(0f, 1f);
            float hx, hz;
            if (obs.shape == NavMeshObstacleShape.Box)
            {
                var candidates = new[] { ex, ey, ez }
                    .Select(v => new { v, len = Mathf.Sqrt(v.x * v.x + v.z * v.z) })
                    .OrderByDescending(c => c.len)
                    .ToArray();
                hx = candidates[0].len;
                hz = candidates[1].len;
                if (hx > 1e-4f) axisX = new Vector2(candidates[0].v.x / hx, candidates[0].v.z / hx);
                if (hz > 1e-4f) axisZ = new Vector2(candidates[1].v.x / hz, candidates[1].v.z / hz);
            }
            else
            {
                float r = Mathf.Max(Mathf.Sqrt(ex.x * ex.x + ex.z * ex.z), Mathf.Sqrt(ez.x * ez.x + ez.z * ez.z));
                hx = r;
                hz = r;
            }
            string shapeStr = obs.shape == NavMeshObstacleShape.Box ? "box" : "capsule";
            navObsJson.Add(
                $"    {{\"nodePath\": {EscJson(GetTransformPath(obs.transform))}, \"shape\": \"{shapeStr}\", \"carve\": true, \"activeByDefault\": {(obs.gameObject.activeInHierarchy ? "true" : "false")}, \"center\": [{F(wc.x)}, {F(wc.y)}, {F(wc.z)}], \"halfExtents\": [{F(hx)}, {F(hy)}, {F(hz)}], \"axisX\": [{F(axisX.x)}, {F(axisX.y)}], \"axisZ\": [{F(axisZ.x)}, {F(axisZ.y)}]}}"
            );
        }
        sb.Append($"  \"navObstacles\": [\n{string.Join(",\n", navObsJson)}\n  ],\n");

        // Invisible overhead roof weather blockers (MeshRenderer disabled, BoxCollider/SphereCollider enabled under Roof)
        var weatherBlockerJson = new List<string>();
        foreach (var col in UnityEngine.Object.FindObjectsOfType<Collider>(true))
        {
            if (col == null || !col.enabled || !col.gameObject.activeInHierarchy) continue;
            var mr = col.GetComponent<MeshRenderer>();
            if (mr != null && mr.enabled) continue;
            string p = GetTransformPath(col.transform);
            bool isRoofPath = p.IndexOf("/Roof", StringComparison.OrdinalIgnoreCase) >= 0 ||
                              col.gameObject.name.IndexOf("Roof", StringComparison.OrdinalIgnoreCase) >= 0;
            if (!isRoofPath) continue;
            if (col is BoxCollider bc)
            {
                Vector3 wc = ToGltfPos(bc.transform.TransformPoint(bc.center));
                Vector3 halfLocal = bc.size * 0.5f;
                Vector3 ex = ToGltfPos(bc.transform.TransformVector(new Vector3(halfLocal.x, 0f, 0f)));
                Vector3 ey = ToGltfPos(bc.transform.TransformVector(new Vector3(0f, halfLocal.y, 0f)));
                Vector3 ez = ToGltfPos(bc.transform.TransformVector(new Vector3(0f, 0f, halfLocal.z)));
                float hy = Mathf.Abs(ex.y) + Mathf.Abs(ey.y) + Mathf.Abs(ez.y);
                var candidates = new[] { ex, ey, ez }
                    .Select(v => new { v, len = Mathf.Sqrt(v.x * v.x + v.z * v.z) })
                    .OrderByDescending(c => c.len)
                    .ToArray();
                float hx = candidates[0].len;
                float hz = candidates[1].len;
                Vector2 axisX = hx > 1e-4f ? new Vector2(candidates[0].v.x / hx, candidates[0].v.z / hx) : new Vector2(1f, 0f);
                Vector2 axisZ = hz > 1e-4f ? new Vector2(candidates[1].v.x / hz, candidates[1].v.z / hz) : new Vector2(0f, 1f);
                weatherBlockerJson.Add(
                    $"    {{\"nodePath\": {EscJson(p)}, \"shape\": \"box\", \"center\": [{F(wc.x)}, {F(wc.y)}, {F(wc.z)}], \"halfExtents\": [{F(hx)}, {F(hy)}, {F(hz)}], \"axisX\": [{F(axisX.x)}, {F(axisX.y)}], \"axisZ\": [{F(axisZ.x)}, {F(axisZ.y)}]}}"
                );
            }
            else if (col is SphereCollider sc)
            {
                Vector3 wc = ToGltfPos(sc.transform.TransformPoint(sc.center));
                Vector3 ls = sc.transform.lossyScale;
                float rx = Mathf.Abs(sc.radius * ls.x);
                float rz = Mathf.Abs(sc.radius * ls.z);
                float r = Mathf.Max(rx, rz);
                weatherBlockerJson.Add(
                    $"    {{\"nodePath\": {EscJson(p)}, \"shape\": \"sphere\", \"center\": [{F(wc.x)}, {F(wc.y)}, {F(wc.z)}], \"radius\": {F(r)}, \"radiusX\": {F(rx)}, \"radiusZ\": {F(rz)}}}"
                );
            }
        }
        if (weatherBlockerJson.Count > 0)
        {
            sb.Append($"  \"weatherBlockers\": [\n{string.Join(",\n", weatherBlockerJson)}\n  ],\n");
        }

        // NavMesh triangulation for walkable clamping
        var navTri = NavMesh.CalculateTriangulation();
        if (navTri.vertices != null && navTri.vertices.Length > 0 && navTri.indices != null && navTri.indices.Length > 0)
        {
            var nvSb = new StringBuilder();
            for (int i = 0; i < navTri.vertices.Length; i++)
            {
                Vector3 gp = ToGltfPos(navTri.vertices[i]);
                if (i > 0) nvSb.Append(',');
                nvSb.Append($"{gp.x:F2},{gp.y:F2},{gp.z:F2}");
            }
            var niSb = new StringBuilder();
            for (int i = 0; i < navTri.indices.Length; i++)
            {
                if (i > 0) niSb.Append(',');
                niSb.Append(navTri.indices[i]);
            }
            var naSb = new StringBuilder();
            if (navTri.areas != null && navTri.areas.Length > 0)
            {
                for (int i = 0; i < navTri.areas.Length; i++)
                {
                    if (i > 0) naSb.Append(',');
                    naSb.Append(navTri.areas[i]);
                }
            }
            sb.Append($"  \"navMesh\": {{\"vertices\": [{nvSb}], \"indices\": [{niSb}], \"areas\": [{naSb}]}}\n");
        }
        else
        {
            sb.Append("  \"navMesh\": null\n");
        }

        sb.Append("}\n");
        File.WriteAllText(metaPath, sb.ToString(), new UTF8Encoding(false));
    }

    private static void CaptureUnityReferenceScreenshot(
        string sceneName,
        bool isWorldMap,
        string outDir,
        GlobalAssetConfig globalCfg)
    {
        try
        {
            Directory.CreateDirectory(outDir);

            // Pose all NPCs via their resolved clips
            var graphs = new List<PlayableGraph>();
            foreach (var anim in UnityEngine.Object.FindObjectsOfType<Animator>(false))
            {
                if (anim == null || anim.gameObject.name == "Zhujue" || anim.transform.root.name == "Player") continue;
                var clip = ResolveNpcDefaultClip(anim.transform, anim, globalCfg);
                if (clip != null)
                {
                    anim.cullingMode = AnimatorCullingMode.AlwaysAnimate;
                    var g = PlayableGraph.Create("RefPose");
                    var o = AnimationPlayableOutput.Create(g, "Out", anim);
                    var p = AnimationClipPlayable.Create(g, clip);
                    o.SetSourcePlayable(p);
                    g.SetTimeUpdateMode(DirectorUpdateMode.Manual);
                    p.SetTime(0.35);
                    g.Evaluate(0f);
                    graphs.Add(g);
                }
            }

            // Determine spawn focus point matching jyx3 runtime
            Vector3 focusPos = Vector3.zero;
            float camFov = 50f;
            var triggers = GameObject.Find("Level/Triggers");
            if (isWorldMap)
            {
                var xm = GameObject.Find("小虾米居") ?? GameObject.Find("Level/Triggers/小虾米居");
                if (xm != null) focusPos = xm.transform.position + new Vector3(4.5f, 0.2f, 2.5f);
                else focusPos = new Vector3(239.3f, 5.15f, 358.3f);
            }
            else if (triggers != null)
            {
                var t0 = triggers.transform.Find("0") ?? triggers.transform.Find("Leave") ?? (triggers.transform.childCount > 0 ? triggers.transform.GetChild(0) : null);
                if (t0 != null) focusPos = t0.position;
            }

            GameObject tempPlayer = null;
            var zhujuePrefab = AssetDatabase.LoadAssetAtPath<GameObject>("Assets/BuildSource/ModelCharacters/Player/Zhujue.prefab");
            if (zhujuePrefab != null)
            {
                tempPlayer = (GameObject)PrefabUtility.InstantiatePrefab(zhujuePrefab);
                tempPlayer.transform.position = focusPos;
                tempPlayer.transform.localScale = Vector3.one * (isWorldMap ? 0.7f : 1f);
                var pAnim = tempPlayer.GetComponentInChildren<Animator>();
                var idleClip = AssetDatabase.LoadAssetAtPath<AnimationClip>("Assets/3D/Animation/EverydayMotionPack/01_Idle/@male_idle_breath.FBX") ?? globalCfg?.defaultIdleClip;
                if (pAnim != null && idleClip != null)
                {
                    pAnim.cullingMode = AnimatorCullingMode.AlwaysAnimate;
                    var g = PlayableGraph.Create("RefPlayerPose");
                    var o = AnimationPlayableOutput.Create(g, "Out", pAnim);
                    var p = AnimationClipPlayable.Create(g, idleClip);
                    o.SetSourcePlayable(p);
                    g.SetTimeUpdateMode(DirectorUpdateMode.Manual);
                    p.SetTime(0.2);
                    g.Evaluate(0f);
                    graphs.Add(g);
                }
            }

            var cam = Camera.main;
            if (cam != null)
            {
                camFov = cam.fieldOfView;
                Vector3 unityOff = isWorldMap
                    ? new Vector3(7f, 9.561f, 8f)
                    : (globalCfg != null && globalCfg.defaultVcamOffset != Vector3.zero ? globalCfg.defaultVcamOffset : new Vector3(7f, 10f, 8f));
                var vcamGo = GameObject.Find("CameraGroup/CM vcam1");
                if (vcamGo != null && isWorldMap)
                {
                    foreach (var mb in vcamGo.GetComponentsInChildren<MonoBehaviour>(true))
                    {
                        var f = mb?.GetType().GetField("m_FollowOffset", BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.Instance);
                        if (f != null && f.FieldType == typeof(Vector3))
                        {
                            var v = (Vector3)f.GetValue(mb);
                            if (v.sqrMagnitude > 0.1f) unityOff = v;
                            break;
                        }
                    }
                }

                var prevPos = cam.transform.position;
                var prevRot = cam.transform.rotation;
                var prevTarget = cam.targetTexture;
                cam.transform.position = focusPos + unityOff;
                cam.transform.LookAt(focusPos + new Vector3(0f, 1.2f, 0f));

                int rw = 1280, rh = 720;
                var rt = new RenderTexture(rw, rh, 24, RenderTextureFormat.ARGB32);
                cam.targetTexture = rt;
                cam.Render();
                var prevActive = RenderTexture.active;
                RenderTexture.active = rt;
                var tex = new Texture2D(rw, rh, TextureFormat.RGB24, false);
                tex.ReadPixels(new Rect(0, 0, rw, rh), 0, 0);
                tex.Apply();
                File.WriteAllBytes(Path.Combine(outDir, sceneName + "_unity.png"), tex.EncodeToPNG());

                RenderTexture.active = prevActive;
                cam.targetTexture = prevTarget;
                cam.transform.position = prevPos;
                cam.transform.rotation = prevRot;
                UnityEngine.Object.DestroyImmediate(tex);
                UnityEngine.Object.DestroyImmediate(rt);
                Debug.Log($"[Jyx3Exporter] Captured Unity reference: {sceneName}_unity.png (fov={camFov}, off={unityOff})");
            }

            if (tempPlayer != null) UnityEngine.Object.DestroyImmediate(tempPlayer);
            foreach (var g in graphs) if (g.IsValid()) g.Destroy();
        }
        catch (Exception ex)
        {
            Debug.LogWarning($"[Jyx3Exporter] CaptureRefs failed for {sceneName}: {ex.Message}");
        }
    }

    private static string Vec3Json(Vector3 v) => $"{{\"x\":{F(v.x)},\"y\":{F(v.y)},\"z\":{F(v.z)}}}";
    private static string ColorJson(Color c) => EscJson("#" + ColorUtility.ToHtmlStringRGB(c));

    // =========================================================================
    // CHARACTER MODELS & ANIMATIONS EXPORT (.glb + manifest.json)
    // =========================================================================

    private static GlobalAssetConfig LoadGlobalConfig()
    {
        var cfg = Resources.Load<GlobalAssetConfig>("GlobalAssetConfig");
        if (cfg != null) return cfg;
        return AssetDatabase.LoadAssetAtPath<GlobalAssetConfig>("Assets/Resources/GlobalAssetConfig.asset");
    }

    private static void ExportAllCharacterModels(ExportOptions opts)
    {
        string modelsDir = Path.Combine(opts.OutDir, "models");
        Directory.CreateDirectory(modelsDir);

        var globalCfg = LoadGlobalConfig();
        var modelAssetGuids = AssetDatabase.FindAssets("t:ModelAsset");

        var manifest = new Dictionary<string, string>(StringComparer.Ordinal);
        var exportedPrefabs = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);

        // Create clean temporary preview scene for instantiating and sampling skeletons
        var previewScene = EditorSceneManager.NewScene(NewSceneSetup.EmptyScene, NewSceneMode.Single);

        // 1. Ensure Player prefab (Zhujue) is always exported
        var zhujuePrefab = AssetDatabase.LoadAssetAtPath<GameObject>("Assets/BuildSource/ModelCharacters/Player/Zhujue.prefab");
        if (zhujuePrefab != null)
        {
            bool skipZhujueIfExists = opts.SkipExisting && !opts.OnlyFilters.Contains("Zhujue");
            string rel = ExportCharacterPrefabIfNeeded(zhujuePrefab, "Zhujue", modelsDir, skipZhujueIfExists, globalCfg, null, exportedPrefabs);
            if (!string.IsNullOrEmpty(rel))
            {
                manifest["Zhujue"] = rel;
                manifest["小虾米"] = rel;
            }
        }

        // 2. Export all ModelAssets (JYX2 + SAMPLE)
        foreach (string guid in modelAssetGuids)
        {
            string assetPath = AssetDatabase.GUIDToAssetPath(guid);
            var ma = AssetDatabase.LoadAssetAtPath<Jyx2.ModelAsset>(assetPath);
            if (ma == null || ma.m_View == null) continue;

            if (opts.OnlyFilters.Count > 0 &&
                !opts.OnlyFilters.Contains("ALL_MODELS") &&
                !opts.OnlyFilters.Contains(ma.name) &&
                !opts.OnlyFilters.Contains(ma.m_View.name))
            {
                continue;
            }

            string rel = ExportCharacterPrefabIfNeeded(
                ma.m_View,
                ma.m_View.name,
                modelsDir,
                opts.SkipExisting,
                globalCfg,
                ma,
                exportedPrefabs);

            if (!string.IsNullOrEmpty(rel))
            {
                manifest[ma.name] = rel;
                if (assetPath.IndexOf("/SAMPLE/", StringComparison.OrdinalIgnoreCase) >= 0)
                {
                    manifest["sample:" + ma.name] = rel;
                }
            }
        }

        // Write manifest.json (only on full export so filtered --only runs don't clobber the full catalog)
        if (opts.OnlyFilters.Count == 0 || opts.OnlyFilters.Contains("ALL_MODELS"))
        {
            var msb = new StringBuilder();
            msb.Append("{\n");
            var keys = manifest.Keys.OrderBy(k => k, StringComparer.Ordinal).ToList();
            for (int i = 0; i < keys.Count; i++)
            {
                string k = keys[i];
                msb.Append($"  {EscJson(k)}: {EscJson(manifest[k])}");
                if (i < keys.Count - 1) msb.Append(',');
                msb.Append('\n');
            }
            msb.Append("}\n");
            File.WriteAllText(Path.Combine(modelsDir, "manifest.json"), msb.ToString(), new UTF8Encoding(false));
            Debug.Log($"[Jyx3Exporter] Exported {exportedPrefabs.Count} unique character .glb models ({keys.Count} manifest entries).");
        }
        else
        {
            Debug.Log($"[Jyx3Exporter] Exported {exportedPrefabs.Count} filtered character .glb models (manifest.json preserved).");
        }
    }

    private static string ExportCharacterPrefabIfNeeded(
        GameObject prefab,
        string preferredName,
        string modelsDir,
        bool skipExisting,
        GlobalAssetConfig globalCfg,
        Jyx2.ModelAsset modelAsset,
        Dictionary<string, string> exportedPrefabs)
    {
        string prefabPath = AssetDatabase.GetAssetPath(prefab);
        if (string.IsNullOrEmpty(prefabPath)) prefabPath = preferredName;

        if (exportedPrefabs.TryGetValue(prefabPath, out string alreadyRel))
        {
            return alreadyRel;
        }

        string safeName = SanitizeFileName(preferredName);
        if (string.IsNullOrEmpty(safeName)) safeName = "role_" + Mathf.Abs(prefabPath.GetHashCode());
        string glbPath = Path.Combine(modelsDir, safeName + ".glb");
        string relUrl = $"/assets/jyx2-3d/models/{safeName}.glb";

        if (skipExisting && File.Exists(glbPath))
        {
            exportedPrefabs[prefabPath] = relUrl;
            return relUrl;
        }

        GameObject inst = null;
        try
        {
            inst = (GameObject)PrefabUtility.InstantiatePrefab(prefab);
            inst.transform.position = Vector3.zero;
            inst.transform.rotation = Quaternion.identity;
            inst.transform.localScale = Vector3.one;

            var gltf = new GltfBufferWriter { MaxTextureRes = 512 };

            // Map every Transform inside instance -> glTF node index
            var tfToNode = new Dictionary<Transform, int>();
            var boneList = new List<Transform>();
            int rootNodeIdx = BuildNodeHierarchyWithPose(gltf, inst.transform, tfToNode, boneList, Vector3.zero, Quaternion.identity, Vector3.one);

            // Export SkinnedMeshRenderers parented under rootNodeIdx so hierarchy + skeletons match scene-embedded NPCs
            var smrChildren = new List<int>();
            var smrs = inst.GetComponentsInChildren<SkinnedMeshRenderer>(true);
            foreach (var smr in smrs)
            {
                if (!smr.enabled || smr.sharedMesh == null) continue;
                int meshIdx = AddMeshToGltf(gltf, smr.sharedMesh, smr.sharedMaterials, isSkinned: true, out bool ok);
                if (!ok || meshIdx < 0) continue;

                int skinIdx = BuildSkinForSmr(gltf, smr, tfToNode, fallbackNodeIdx: rootNodeIdx);
                int smrNode = gltf.AddNode(
                    smr.name + "_Skin",
                    Vector3.zero, Quaternion.identity, Vector3.one,
                    meshIdx: meshIdx,
                    skinIdx: skinIdx);
                smrChildren.Add(smrNode);
            }

            // Export static child MeshRenderers (e.g. props/weapons on character)
            foreach (var mf in inst.GetComponentsInChildren<MeshFilter>(false))
            {
                var mr = mf.GetComponent<MeshRenderer>();
                if (mr == null || !mr.enabled || mf.sharedMesh == null) continue;
                if (!tfToNode.TryGetValue(mf.transform, out int ownerNode)) continue;
                int meshIdx = AddMeshToGltf(gltf, mf.sharedMesh, mr.sharedMaterials, false, out bool ok);
                if (ok && meshIdx >= 0)
                {
                    gltf.Nodes[ownerNode] = InjectFieldIntoJsonObj(gltf.Nodes[ownerNode], $"\"mesh\":{meshIdx}");
                }
            }

            if (smrChildren.Count > 0)
            {
                gltf.Nodes[rootNodeIdx] = AppendChildrenToNodeJson(gltf.Nodes[rootNodeIdx], smrChildren);
            }
            gltf.RootNodes.Add(rootNodeIdx);

            // Sample full AnimationClip repertoire via PlayableGraph (preserving all posed bone transforms)
            var animClips = CollectCharacterClips(inst, preferredName, globalCfg);
            bool logBones = preferredName.Equals("Zhujue", StringComparison.OrdinalIgnoreCase);
            foreach (var kv in animClips)
            {
                int maxF = kv.Value != null && kv.Value.length > 3.0f ? 150 : 60;
                bool clampFloor = kv.Key == "StandUp" || kv.Key == "Laying";
                SampleAndAddAnimation(gltf, inst, boneList, tfToNode, kv.Key, kv.Value, targetFps: 20, maxFrames: maxF, logPelvisStats: logBones, clampFootFloor: clampFloor);
            }

            gltf.WriteGlb(glbPath);
            exportedPrefabs[prefabPath] = relUrl;
            return relUrl;
        }
        catch (Exception ex)
        {
            Debug.LogWarning($"[Jyx3Exporter] Failed model {preferredName}: {ex.Message}");
            return null;
        }
        finally
        {
            if (inst != null) UnityEngine.Object.DestroyImmediate(inst);
        }
    }

    private static string InjectFieldIntoJsonObj(string jsonObj, string fieldKeyValue)
    {
        if (string.IsNullOrEmpty(jsonObj) || !jsonObj.EndsWith("}")) return jsonObj;
        return jsonObj.Substring(0, jsonObj.Length - 1) + "," + fieldKeyValue + "}";
    }

    private static int BuildNodeHierarchyWithPose(
        GltfBufferWriter gltf,
        Transform t,
        Dictionary<Transform, int> tfToNode,
        List<Transform> boneList,
        Vector3 rootPos,
        Quaternion rootRot,
        Vector3 rootScale,
        bool isRoot = true)
    {
        var childIndices = new List<int>();
        for (int i = 0; i < t.childCount; i++)
        {
            int c = BuildNodeHierarchyWithPose(gltf, t.GetChild(i), tfToNode, boneList, Vector3.zero, Quaternion.identity, Vector3.one, isRoot: false);
            childIndices.Add(c);
        }

        Vector3 lp = isRoot ? rootPos : ToGltfPos(t.localPosition);
        Quaternion lr = isRoot ? rootRot : ToGltfRot(t.localRotation);
        Vector3 ls = isRoot ? rootScale : t.localScale;

        int nodeIdx = gltf.AddNode(t.name, lp, lr, ls, children: childIndices);
        tfToNode[t] = nodeIdx;
        boneList.Add(t);
        return nodeIdx;
    }

    private static AnimationClip LoadAnimationClipFromAsset(string assetPath, string preferredClipName = null)
    {
        var objs = AssetDatabase.LoadAllAssetsAtPath(assetPath);
        if (objs == null || objs.Length == 0) return null;
        AnimationClip fallback = null;
        foreach (var o in objs)
        {
            var clip = o as AnimationClip;
            if (clip == null || clip.name.StartsWith("__preview__", StringComparison.OrdinalIgnoreCase)) continue;
            if (!string.IsNullOrEmpty(preferredClipName))
            {
                if (clip.name.Equals(preferredClipName, StringComparison.OrdinalIgnoreCase)) return clip;
            }
            if (fallback == null) fallback = clip;
        }
        return fallback ?? AssetDatabase.LoadAssetAtPath<AnimationClip>(assetPath);
    }

    private static void RegisterClipByTag(Dictionary<string, AnimationClip> clips, string tag, AnimationClip c)
    {
        if (c == null || string.IsNullOrEmpty(tag)) return;
        string ln = tag.ToLowerInvariant();
        if (!clips.ContainsKey("Idle") && (ln.Contains("idle") || ln.Contains("stand") || tag.Contains("站立"))) clips["Idle"] = c;
        else if (!clips.ContainsKey("BattleIdle") && (ln.Contains("battle") || tag.Contains("战斗"))) clips["BattleIdle"] = c;
        else if (!clips.ContainsKey("Walk") && (ln.Contains("walk") || ln.Contains("move") || ln.Contains("run") || ln.Contains("glide"))) clips["Walk"] = c;
        else if (!clips.ContainsKey("Attack") && (ln.Contains("attack") || ln.Contains("magic") || ln.Contains("sword") || ln.Contains("blade") || ln.Contains("kick") || ln.Contains("bite") || ln.Contains("cast") || tag.Contains("拳"))) clips["Attack"] = c;
        else if (!clips.ContainsKey("BeHit") && (ln.Contains("hit") || ln.Contains("hurt") || ln.Contains("stun"))) clips["BeHit"] = c;
        else if (!clips.ContainsKey("Die") && (ln.Contains("die") || ln.Contains("death"))) clips["Die"] = c;
    }

    private static Dictionary<string, AnimationClip> CollectCharacterClips(GameObject inst, string modelName, GlobalAssetConfig globalCfg)
    {
        var clips = new Dictionary<string, AnimationClip>(StringComparer.Ordinal);
        var anim = inst.GetComponentInChildren<Animator>(true);
        bool isNonHumanoidAnimal = anim != null && !anim.isHuman &&
            (modelName.IndexOf("bear", StringComparison.OrdinalIgnoreCase) >= 0 ||
             modelName.IndexOf("wolf", StringComparison.OrdinalIgnoreCase) >= 0 ||
             modelName.IndexOf("viper", StringComparison.OrdinalIgnoreCase) >= 0 ||
             modelName.IndexOf("crocodile", StringComparison.OrdinalIgnoreCase) >= 0 ||
             modelName.IndexOf("huozhizhu", StringComparison.OrdinalIgnoreCase) >= 0 ||
             modelName.IndexOf("spider", StringComparison.OrdinalIgnoreCase) >= 0);

        if (anim != null && anim.runtimeAnimatorController != null)
        {
            if (anim.runtimeAnimatorController is AnimatorController ac && ac.layers != null && ac.layers.Length > 0)
            {
                var sm = ac.layers[0].stateMachine;
                if (sm != null && sm.states != null)
                {
                    foreach (var st in sm.states)
                    {
                        var c = ExtractFirstClipFromMotion(st.state.motion);
                        if (c != null)
                        {
                            RegisterClipByTag(clips, st.state.name + " " + c.name, c);
                        }
                    }
                }
            }
            foreach (var c in anim.runtimeAnimatorController.animationClips)
            {
                if (c == null) continue;
                RegisterClipByTag(clips, c.name, c);
            }
        }

        // Fallback scan of animal pack FBX clips so Bear/Wolf/Crocodile/Viper always get Attack/Walk/Die
        if (isNonHumanoidAnimal && (!clips.ContainsKey("Attack") || !clips.ContainsKey("Die") || !clips.ContainsKey("Walk")))
        {
            string animalPrefix = "";
            if (modelName.IndexOf("bear", StringComparison.OrdinalIgnoreCase) >= 0) animalPrefix = "Bear_";
            else if (modelName.IndexOf("wolf", StringComparison.OrdinalIgnoreCase) >= 0) animalPrefix = "Wolf_";
            else if (modelName.IndexOf("viper", StringComparison.OrdinalIgnoreCase) >= 0) animalPrefix = "Viper_";
            else if (modelName.IndexOf("crocodile", StringComparison.OrdinalIgnoreCase) >= 0) animalPrefix = "Crocodile_";

            if (!string.IsNullOrEmpty(animalPrefix) && Directory.Exists("Assets/3D/Animal pack deluxe/Animations"))
            {
                foreach (string f in Directory.GetFiles("Assets/3D/Animal pack deluxe/Animations", animalPrefix + "*.fbx"))
                {
                    var c = LoadAnimationClipFromAsset(f.Replace('\\', '/'));
                    if (c != null) RegisterClipByTag(clips, Path.GetFileNameWithoutExtension(f), c);
                }
            }
        }

        if (modelName.Equals("Zhujue", StringComparison.OrdinalIgnoreCase))
        {
            var breath = LoadAnimationClipFromAsset("Assets/3D/Animation/EverydayMotionPack/01_Idle/@male_idle_breath.FBX");
            if (breath != null) clips["Idle"] = breath;

            var fist = AssetDatabase.LoadAssetAtPath<AnimationClip>("Assets/BuildSource/Animations/Luohanquan.anim");
            if (fist != null) clips["Attack"] = fist;

            var sword = AssetDatabase.LoadAssetAtPath<AnimationClip>("Assets/BuildSource/Animations/commonact_sword.anim");
            if (sword != null) clips["SwordAttack"] = sword;

            // Real Jyx2Timeline Humanoid cutscene animations
            var laying = LoadAnimationClipFromAsset("Assets/3D/Jyx2Timeline/Animation/FromMixamo/xbot@Laying.fbx");
            if (laying != null) clips["Laying"] = laying;

            var standUp = LoadAnimationClipFromAsset("Assets/3D/Jyx2Timeline/Animation/FromMixamo/xbot@Standing Up.fbx", "Standing Up");
            if (standUp != null) clips["StandUp"] = standUp;

            var stun = LoadAnimationClipFromAsset("Assets/3D/Jyx2Timeline/Animation/H2/nan@Com_Stun2.FBX");
            if (stun != null) clips["Stun"] = stun;

            var mazeLook = LoadAnimationClipFromAsset("Assets/3D/Jyx2Timeline/Animation/FromMixamo/xbot@Look Around.fbx");
            if (mazeLook != null) clips["MazeLook"] = mazeLook;

            var lookAround = LoadAnimationClipFromAsset("Assets/3D/Jyx2Timeline/Animation/FromMixamo/xbot@Looking Around.fbx", "Looking Around");
            if (lookAround != null) clips["LookAround"] = lookAround;

            var lookAroundIdle = LoadAnimationClipFromAsset("Assets/3D/Jyx2Timeline/Animation/FromMixamo/xbot@Looking Around.fbx", "Looking Around Idle");
            if (lookAroundIdle != null) clips["LookAroundIdle"] = lookAroundIdle;

            var lookLeft = LoadAnimationClipFromAsset("Assets/3D/Jyx2Timeline/Animation/FromMixamo/xbot@Looking Right.fbx");
            if (lookLeft != null) clips["LookLeft"] = lookLeft;

            var turnAround = LoadAnimationClipFromAsset("Assets/3D/Jyx2Timeline/Animation/FromMixamo/xbot@Left Turn.fbx");
            if (turnAround != null) clips["TurnAround"] = turnAround;

            var faint = LoadAnimationClipFromAsset("Assets/3D/Jyx2Timeline/Animation/FromAssetStore/Dead_03.fbx");
            if (faint != null) clips["Faint"] = faint;

            var drink = LoadAnimationClipFromAsset("Assets/3D/Jyx2Timeline/Animation/FromAssetStore/RPG-Character@Drink1.FBX");
            if (drink != null) clips["Drink"] = drink;

            var search = LoadAnimationClipFromAsset("Assets/3D/Jyx2Timeline/Animation/FromMixamo/xbot@Searching Pockets.fbx");
            if (search != null) clips["Search"] = search;

            var pullSword = LoadAnimationClipFromAsset("Assets/3D/Jyx2Timeline/Animation/FromAssetStore/RPG-Character@UnSheath-ToUnarmed.FBX");
            if (pullSword != null) clips["PullSword"] = pullSword;
        }

        var defaultIdle = (globalCfg != null && globalCfg.defaultIdleClip != null)
            ? globalCfg.defaultIdleClip
            : AssetDatabase.LoadAssetAtPath<AnimationClip>("Assets/BuildSource/Animations/主角动作/Mainrolestand_loop.anim");
        var defaultMove = (globalCfg != null && globalCfg.defaultMoveClip != null)
            ? globalCfg.defaultMoveClip
            : AssetDatabase.LoadAssetAtPath<AnimationClip>("Assets/BuildSource/Animations/map_Mainrolemove.anim");
        var defaultBeHit = (globalCfg != null && globalCfg.defaultBeHitClip != null)
            ? globalCfg.defaultBeHitClip
            : AssetDatabase.LoadAssetAtPath<AnimationClip>("Assets/BuildSource/Animations/StandardBeaten.anim");
        var defaultDie = (globalCfg != null && globalCfg.defaultDieClips != null && globalCfg.defaultDieClips.Count > 0 && globalCfg.defaultDieClips[0] != null)
            ? globalCfg.defaultDieClips[0]
            : AssetDatabase.LoadAssetAtPath<AnimationClip>("Assets/BuildSource/Animations/Unarmed-Death1.anim");
        var useItemClip = (globalCfg != null && globalCfg.useItemClip != null)
            ? globalCfg.useItemClip
            : AssetDatabase.LoadAssetAtPath<AnimationClip>("Assets/BuildSource/Animations/EatMedicine.anim");
        var anqiClip = (globalCfg != null && globalCfg.anqiClip != null)
            ? globalCfg.anqiClip
            : AssetDatabase.LoadAssetAtPath<AnimationClip>("Assets/BuildSource/Animations/DarkerAction.anim");

        if (!isNonHumanoidAnimal)
        {
            if (!clips.ContainsKey("Idle") && defaultIdle != null) clips["Idle"] = defaultIdle;
            if (!clips.ContainsKey("BattleIdle") && defaultIdle != null) clips["BattleIdle"] = defaultIdle;
            if (!clips.ContainsKey("Walk") && defaultMove != null) clips["Walk"] = defaultMove;
            if (!clips.ContainsKey("BeHit") && defaultBeHit != null) clips["BeHit"] = defaultBeHit;
            if (!clips.ContainsKey("Die") && defaultDie != null) clips["Die"] = defaultDie;
            if (!clips.ContainsKey("Attack"))
            {
                var atkFallback = AssetDatabase.LoadAssetAtPath<AnimationClip>("Assets/BuildSource/Animations/Luohanquan.anim");
                if (atkFallback != null) clips["Attack"] = atkFallback;
            }
            if (!clips.ContainsKey("SwordAttack"))
            {
                var swFallback = AssetDatabase.LoadAssetAtPath<AnimationClip>("Assets/BuildSource/Animations/commonact_sword.anim");
                if (swFallback != null) clips["SwordAttack"] = swFallback;
            }
        }
        else
        {
            if (!clips.ContainsKey("BattleIdle") && clips.ContainsKey("Idle")) clips["BattleIdle"] = clips["Idle"];
        }
        if (modelName.Equals("Zhujue", StringComparison.OrdinalIgnoreCase))
        {
            var bm1 = (globalCfg != null && globalCfg.bigMapIdleClips != null && globalCfg.bigMapIdleClips.Count > 0 && globalCfg.bigMapIdleClips[0] != null)
                ? globalCfg.bigMapIdleClips[0]
                : AssetDatabase.LoadAssetAtPath<AnimationClip>("Assets/BuildSource/Animations/主角动作/Mainrolestand01.anim");
            var bm2 = (globalCfg != null && globalCfg.bigMapIdleClips != null && globalCfg.bigMapIdleClips.Count > 1 && globalCfg.bigMapIdleClips[1] != null)
                ? globalCfg.bigMapIdleClips[1]
                : AssetDatabase.LoadAssetAtPath<AnimationClip>("Assets/BuildSource/Animations/主角动作/Mainrolestand02.anim");
            if (bm1 != null) clips["BigMapIdle1"] = bm1;
            if (bm2 != null) clips["BigMapIdle2"] = bm2;
        }
        if (!isNonHumanoidAnimal)
        {
            if (!clips.ContainsKey("UseItem") && useItemClip != null) clips["UseItem"] = useItemClip;
            if (!clips.ContainsKey("Anqi") && anqiClip != null) clips["Anqi"] = anqiClip;
        }

        return clips;
    }

    private static void SampleAndAddAnimation(
        GltfBufferWriter gltf,
        GameObject root,
        List<Transform> bones,
        Dictionary<Transform, int> tfToNode,
        string clipName,
        AnimationClip clip,
        int targetFps = 20,
        int maxFrames = 60,
        bool logPelvisStats = false,
        bool clampFootFloor = false)
    {
        if (clip == null || clip.length <= 0.01f) return;

        int bCount = bones.Count;
        var restGltfPos = new Vector3[bCount];
        var restGltfRot = new Quaternion[bCount];
        var restLocalPos = new Vector3[bCount];
        var restLocalRot = new Quaternion[bCount];
        for (int b = 0; b < bCount; b++)
        {
            var bt = bones[b];
            restLocalPos[b] = bt.localPosition;
            restLocalRot[b] = bt.localRotation;
            restGltfPos[b] = ToGltfPos(bt.localPosition);
            restGltfRot[b] = ToGltfRot(bt.localRotation);
        }

        int frameCount = Mathf.Clamp(Mathf.CeilToInt(clip.length * targetFps) + 1, 2, maxFrames);
        float[] times = new float[frameCount];
        for (int f = 0; f < frameCount; f++)
        {
            times[f] = (f == frameCount - 1) ? clip.length : (clip.length * f / (frameCount - 1));
        }

        var posTracks = new Vector3[bCount][];
        var rotTracks = new Quaternion[bCount][];
        for (int b = 0; b < bCount; b++)
        {
            posTracks[b] = new Vector3[frameCount];
            rotTracks[b] = new Quaternion[frameCount];
        }

        var animator = root.GetComponentInChildren<Animator>(true);
        bool addedTempAnim = false;
        AnimatorCullingMode prevCull = AnimatorCullingMode.CullUpdateTransforms;
        bool prevRootMotion = false;
        bool prevAnimEnabled = true;
        if (animator == null)
        {
            animator = root.AddComponent<Animator>();
            addedTempAnim = true;
        }
        prevCull = animator.cullingMode;
        prevRootMotion = animator.applyRootMotion;
        prevAnimEnabled = animator.enabled;

        // PlayableGraph.Evaluate() is a no-op when the Animator or any ancestor is inactive;
        // temporarily activate inactive ancestors from outermost down and restore in finally.
        var reactivatedAncestors = new List<GameObject>();
        for (Transform cur = animator.transform; cur != null; cur = cur.parent)
        {
            if (!cur.gameObject.activeSelf)
            {
                reactivatedAncestors.Add(cur.gameObject);
            }
        }
        reactivatedAncestors.Reverse();
        foreach (var go in reactivatedAncestors)
        {
            go.SetActive(true);
        }

        animator.enabled = true;
        animator.cullingMode = AnimatorCullingMode.AlwaysAnimate;
        animator.applyRootMotion = false;

        bool usePlayable = animator != null && (!clip.legacy || animator.isHuman || animator.avatar != null);
        PlayableGraph graph = default;
        AnimationClipPlayable playable = default;

        try
        {
            if (usePlayable)
            {
                graph = PlayableGraph.Create("Jyx3Sample");
                var output = AnimationPlayableOutput.Create(graph, "Anim", animator);
                playable = AnimationClipPlayable.Create(graph, clip);
                output.SetSourcePlayable(playable);
                graph.SetTimeUpdateMode(DirectorUpdateMode.Manual);
            }

            for (int f = 0; f < frameCount; f++)
            {
                if (usePlayable)
                {
                    playable.SetTime(times[f]);
                    graph.Evaluate(0f);
                }
                else
                {
                    clip.SampleAnimation(root, times[f]);
                }

                float floorLiftY = 0f;
                int hipsTrackIdx = -1;
                if (clampFootFloor)
                {
                    float minWorldY = float.MaxValue;
                    for (int b = 0; b < bCount; b++)
                    {
                        var bt = bones[b];
                        if (bt == null || bt == root.transform) continue;
                        var bn = bt.name;
                        if (hipsTrackIdx < 0 && (bn.IndexOf("Hips", StringComparison.OrdinalIgnoreCase) >= 0 || bn.IndexOf("Pelvis", StringComparison.OrdinalIgnoreCase) >= 0))
                        {
                            hipsTrackIdx = b;
                        }
                        if (bn.IndexOf("Foot", StringComparison.OrdinalIgnoreCase) >= 0 ||
                            bn.IndexOf("Hips", StringComparison.OrdinalIgnoreCase) >= 0 ||
                            bn.IndexOf("Pelvis", StringComparison.OrdinalIgnoreCase) >= 0)
                        {
                            float wy = bt.position.y - root.transform.position.y;
                            if (wy < minWorldY) minWorldY = wy;
                        }
                    }
                    if (minWorldY < 0.11f)
                    {
                        floorLiftY = 0.11f - minWorldY;
                    }
                }

                for (int b = 0; b < bCount; b++)
                {
                    var bt = bones[b];
                    if (bt == root.transform)
                    {
                        posTracks[b][f] = restGltfPos[b];
                        rotTracks[b][f] = restGltfRot[b];
                    }
                    else
                    {
                        var gp = ToGltfPos(bt.localPosition);
                        if (b == hipsTrackIdx && floorLiftY > 0f)
                        {
                            gp.y += floorLiftY;
                        }
                        posTracks[b][f] = gp;
                        rotTracks[b][f] = ToGltfRot(bt.localRotation);
                    }
                }
            }
        }
        finally
        {
            if (graph.IsValid()) graph.Destroy();
            if (addedTempAnim && animator != null)
            {
                UnityEngine.Object.DestroyImmediate(animator);
            }
            else if (animator != null)
            {
                animator.cullingMode = prevCull;
                animator.applyRootMotion = prevRootMotion;
                animator.enabled = prevAnimEnabled;
            }
            for (int b = 0; b < bCount; b++)
            {
                if (bones[b] != null)
                {
                    bones[b].localPosition = restLocalPos[b];
                    bones[b].localRotation = restLocalRot[b];
                }
            }
            for (int i = reactivatedAncestors.Count - 1; i >= 0; i--)
            {
                if (reactivatedAncestors[i] != null)
                {
                    reactivatedAncestors[i].SetActive(false);
                }
            }
        }

        int fullTimeAcc = -1;
        int pairTimeAcc = -1;
        var samplers = new List<string>();
        var channels = new List<string>();

        for (int b = 0; b < bCount; b++)
        {
            var bt = bones[b];
            if (bt == root.transform) continue;
            if (!tfToNode.TryGetValue(bt, out int nodeIdx)) continue;

            // Emit rotation track if it varies across frames OR if frame 0 differs from bind/rest pose (prevents T-pose snapback!)
            bool rotVaries = false;
            Quaternion r0 = rotTracks[b][0];
            for (int f = 1; f < frameCount; f++)
            {
                if (Mathf.Abs(Quaternion.Dot(r0, rotTracks[b][f])) < 0.9999f)
                {
                    rotVaries = true;
                    break;
                }
            }
            bool rotDiffersFromRest = Mathf.Abs(Quaternion.Dot(restGltfRot[b], r0)) < 0.9995f;

            if (rotVaries)
            {
                if (fullTimeAcc < 0) fullTimeAcc = gltf.AddFloatAccessor(times, withMinMax: true);
                var rVec4 = new Vector4[frameCount];
                for (int f = 0; f < frameCount; f++)
                {
                    var q = rotTracks[b][f];
                    rVec4[f] = new Vector4(q.x, q.y, q.z, q.w);
                }
                int rotAcc = gltf.AddVec4Accessor(rVec4);
                int sIdx = samplers.Count;
                samplers.Add($"{{\"input\":{fullTimeAcc},\"interpolation\":\"LINEAR\",\"output\":{rotAcc}}}");
                channels.Add($"{{\"sampler\":{sIdx},\"target\":{{\"node\":{nodeIdx},\"path\":\"rotation\"}}}}");
            }
            else if (rotDiffersFromRest)
            {
                if (pairTimeAcc < 0) pairTimeAcc = gltf.AddFloatAccessor(new[] { 0f, clip.length }, withMinMax: true);
                int rotAcc = gltf.AddVec4Accessor(new[]
                {
                    new Vector4(r0.x, r0.y, r0.z, r0.w),
                    new Vector4(r0.x, r0.y, r0.z, r0.w)
                });
                int sIdx = samplers.Count;
                samplers.Add($"{{\"input\":{pairTimeAcc},\"interpolation\":\"LINEAR\",\"output\":{rotAcc}}}");
                channels.Add($"{{\"sampler\":{sIdx},\"target\":{{\"node\":{nodeIdx},\"path\":\"rotation\"}}}}");
            }

            bool posVaries = false;
            Vector3 p0 = posTracks[b][0];
            for (int f = 1; f < frameCount; f++)
            {
                if ((posTracks[b][f] - p0).sqrMagnitude > 1e-6f)
                {
                    posVaries = true;
                    break;
                }
            }
            bool posDiffersFromRest = (p0 - restGltfPos[b]).sqrMagnitude > 1e-5f;

            if (posVaries)
            {
                if (fullTimeAcc < 0) fullTimeAcc = gltf.AddFloatAccessor(times, withMinMax: true);
                int posAcc = gltf.AddVec3Accessor(posTracks[b]);
                int sIdx = samplers.Count;
                samplers.Add($"{{\"input\":{fullTimeAcc},\"interpolation\":\"LINEAR\",\"output\":{posAcc}}}");
                channels.Add($"{{\"sampler\":{sIdx},\"target\":{{\"node\":{nodeIdx},\"path\":\"translation\"}}}}");
            }
            else if (posDiffersFromRest)
            {
                if (pairTimeAcc < 0) pairTimeAcc = gltf.AddFloatAccessor(new[] { 0f, clip.length }, withMinMax: true);
                int posAcc = gltf.AddVec3Accessor(new[] { p0, p0 });
                int sIdx = samplers.Count;
                samplers.Add($"{{\"input\":{pairTimeAcc},\"interpolation\":\"LINEAR\",\"output\":{posAcc}}}");
                channels.Add($"{{\"sampler\":{sIdx},\"target\":{{\"node\":{nodeIdx},\"path\":\"translation\"}}}}");
            }
        }

        if (channels.Count > 0)
        {
            if (logPelvisStats)
            {
                int pelvisIdx = -1;
                for (int b = 0; b < bCount; b++)
                {
                    var bn = bones[b] != null ? bones[b].name : "";
                    if (bn.IndexOf("Pelvis", StringComparison.OrdinalIgnoreCase) >= 0 || bn.IndexOf("Hips", StringComparison.OrdinalIgnoreCase) >= 0)
                    {
                        pelvisIdx = b;
                        break;
                    }
                }
                if (pelvisIdx >= 0)
                {
                    int mid = frameCount / 2;
                    Debug.Log($"[Jyx3Exporter] Clip '{clipName}' len={clip.length:F2}s frames={frameCount} pelvis({bones[pelvisIdx].name}) Y: start={posTracks[pelvisIdx][0].y:F3}, mid={posTracks[pelvisIdx][mid].y:F3}, end={posTracks[pelvisIdx][frameCount - 1].y:F3}");
                }
                else
                {
                    Debug.Log($"[Jyx3Exporter] Clip '{clipName}' len={clip.length:F2}s frames={frameCount} (pelvis not found)");
                }
            }
            gltf.Animations.Add(
                $"{{\"name\":{EscJson(clipName)},\"samplers\":[{string.Join(",", samplers)}],\"channels\":[{string.Join(",", channels)}]}}"
            );
        }
    }
}
