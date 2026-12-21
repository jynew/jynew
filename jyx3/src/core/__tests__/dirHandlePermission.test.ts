import { describe, expect, it, vi } from 'vitest';
import { ensureDirHandlePermission } from '../../platform/localWorkspace';

type PermState = 'granted' | 'denied' | 'prompt';

function fakeHandle(query: PermState, request: () => Promise<PermState>) {
  return {
    kind: 'directory',
    name: 'proj',
    queryPermission: vi.fn(async () => query),
    requestPermission: vi.fn(request),
  } as unknown as FileSystemDirectoryHandle & {
    queryPermission: ReturnType<typeof vi.fn>;
    requestPermission: ReturnType<typeof vi.fn>;
  };
}

describe('ensureDirHandlePermission', () => {
  it('returns true without requesting when already granted', async () => {
    const h = fakeHandle('granted', async () => 'granted');
    expect(await ensureDirHandlePermission(h, 'readwrite', false)).toBe(true);
    expect(h.requestPermission).not.toHaveBeenCalled();
  });

  it('silently picks up a persistent ("every visit") grant that queryPermission reports as prompt', async () => {
    const h = fakeHandle('prompt', async () => 'granted');
    expect(await ensureDirHandlePermission(h, 'readwrite', false)).toBe(true);
    expect(h.requestPermission).toHaveBeenCalledWith({ mode: 'readwrite' });
  });

  it('treats the no-user-activation SecurityError as not granted when not prompting', async () => {
    const h = fakeHandle('prompt', async () => {
      throw new DOMException('User activation is required to request permissions.', 'SecurityError');
    });
    expect(await ensureDirHandlePermission(h, 'readwrite', false)).toBe(false);
  });

  it('never re-requests a denied permission', async () => {
    const h = fakeHandle('denied', async () => 'granted');
    expect(await ensureDirHandlePermission(h, 'readwrite', true)).toBe(false);
    expect(h.requestPermission).not.toHaveBeenCalled();
  });

  it('prompts when asked to and reports the answer', async () => {
    const h = fakeHandle('prompt', async () => 'granted');
    expect(await ensureDirHandlePermission(h, 'readwrite', true)).toBe(true);
  });
});
