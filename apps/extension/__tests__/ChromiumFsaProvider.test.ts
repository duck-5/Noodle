import { describe, it, expect, beforeEach, jest } from '@jest/globals';
import {
  ChromiumFsaProvider,
  LocalFsPermissionError,
} from '../src/services/fs/ChromiumFsaProvider.js';
import { setMockDirectoryHandle } from './__mocks__/fsaHandleStore.js';
import { mockState, resetAllExtensionMocks } from './__mocks__/webextensionPolyfill.js';

function makeError(name: string, message: string): Error {
  const err = new Error(message);
  err.name = name;
  return err;
}

describe('ChromiumFsaProvider', () => {
  let provider: ChromiumFsaProvider;

  beforeEach(() => {
    resetAllExtensionMocks('chrome');
    setMockDirectoryHandle(null);
    provider = new ChromiumFsaProvider();
  });

  it('translates NotAllowedError and SecurityError in resolveFileHandle/writeFile into LocalFsPermissionError', async () => {
    const dirHandle = {
      name: 'Noodle',
      queryPermission: async () => 'granted',
      getDirectoryHandle: async () => {
        throw makeError('NotAllowedError', 'User revoked directory permission');
      },
      getFileHandle: async () => {
        throw makeError('NotAllowedError', 'User revoked file permission');
      },
    } as unknown as FileSystemDirectoryHandle;

    setMockDirectoryHandle(dirHandle);

    await expect(
      provider.writeFile(
        { moodleFileId: 'res:1:1:a.pdf', relativePath: 'Algo/a.pdf', lastModified: 100 },
        { url: 'https://moodle.tau.ac.il/a.pdf', blob: new Blob(['hello']) }
      )
    ).rejects.toBeInstanceOf(LocalFsPermissionError);

    const fileHandle = {
      createWritable: async () => {
        throw makeError('SecurityError', 'Cross-origin or sandboxed security denial');
      },
    } as unknown as FileSystemFileHandle;

    const okDir = {
      name: 'Noodle',
      queryPermission: async () => 'granted',
      getDirectoryHandle: async () => okDir,
      getFileHandle: async () => fileHandle,
    } as unknown as FileSystemDirectoryHandle;

    setMockDirectoryHandle(okDir);

    await expect(
      provider.writeFile(
        { moodleFileId: 'res:1:2:b.pdf', relativePath: 'Algo/b.pdf', lastModified: 100 },
        { url: 'https://moodle.tau.ac.il/b.pdf', blob: new Blob(['hello']) }
      )
    ).rejects.toBeInstanceOf(LocalFsPermissionError);
  });

  it('checkFilePresence returns present, missing, or unverifiable without misclassifying revoked permissions', async () => {
    // Missing root handle -> unverifiable (never triggers autoResyncMissingFiles wipe)
    expect(
      await provider.checkFilePresence({
        moodleFileId: 'res:1:1:a.pdf',
        relativePath: 'Algo/a.pdf',
        lastModified: 100,
      })
    ).toBe('unverifiable');

    // Permission state 'prompt' -> unverifiable
    const promptDir = {
      name: 'Noodle',
      queryPermission: async () => 'prompt',
    } as unknown as FileSystemDirectoryHandle;
    setMockDirectoryHandle(promptDir);

    expect(
      await provider.checkFilePresence({
        moodleFileId: 'res:1:1:a.pdf',
        relativePath: 'Algo/a.pdf',
        lastModified: 100,
      })
    ).toBe('unverifiable');

    // Genuine NotFoundError -> missing
    const missingDir = {
      name: 'Noodle',
      queryPermission: async () => 'granted',
      getDirectoryHandle: async () => missingDir,
      getFileHandle: async () => {
        throw makeError('NotFoundError', 'File does not exist');
      },
    } as unknown as FileSystemDirectoryHandle;
    setMockDirectoryHandle(missingDir);

    expect(
      await provider.checkFilePresence({
        moodleFileId: 'res:1:1:a.pdf',
        relativePath: 'Algo/a.pdf',
        lastModified: 100,
      })
    ).toBe('missing');

    // Present handle -> present
    const presentDir = {
      name: 'Noodle',
      queryPermission: async () => 'granted',
      getDirectoryHandle: async () => presentDir,
      getFileHandle: async () => ({}) as FileSystemFileHandle,
    } as unknown as FileSystemDirectoryHandle;
    setMockDirectoryHandle(presentDir);

    expect(
      await provider.checkFilePresence({
        moodleFileId: 'res:1:1:a.pdf',
        relativePath: 'Algo/a.pdf',
        lastModified: 100,
      })
    ).toBe('present');
  });

  it('streams source.stream directly into FileSystemWritableFileStream without double closing', async () => {
    const writtenChunks: Uint8Array[] = [];
    let closedCount = 0;
    let abortedCount = 0;

    const writable = new WritableStream<Uint8Array>({
      write(chunk) {
        writtenChunks.push(chunk);
      },
      close() {
        closedCount++;
      },
      abort() {
        abortedCount++;
      },
    }) as unknown as FileSystemWritableFileStream;

    const fileHandle = {
      createWritable: async () => writable,
    } as unknown as FileSystemFileHandle;

    const dirHandle = {
      name: 'Noodle',
      queryPermission: async () => 'granted',
      getDirectoryHandle: async () => dirHandle,
      getFileHandle: async () => fileHandle,
    } as unknown as FileSystemDirectoryHandle;
    setMockDirectoryHandle(dirHandle);

    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array([1, 2, 3]));
        controller.enqueue(new Uint8Array([4, 5]));
        controller.close();
      },
    });

    const record = await provider.writeFile(
      { moodleFileId: 'res:1:3:c.bin', relativePath: 'Algo/c.bin', lastModified: 200 },
      { url: 'https://moodle.tau.ac.il/c.bin', stream }
    );

    expect(record.origin).toBe('fsa');
    expect(closedCount).toBe(1);
    expect(abortedCount).toBe(0);
    expect(writtenChunks.reduce((sum, c) => sum + c.byteLength, 0)).toBe(5);
  });

  it('selectRootDirectory compares prevHandle.isSameEntry and returns changed accurately', async () => {
    const prevWin = (globalThis as Record<string, unknown>).window;
    try {
      const sameHandle = {
        name: 'Noodle',
        queryPermission: async () => 'granted',
        isSameEntry: async (other: unknown) => other === sameHandle,
      } as unknown as FileSystemDirectoryHandle;

      const differentSameNameHandle = {
        name: 'Noodle',
        queryPermission: async () => 'granted',
        isSameEntry: async (other: unknown) => other === differentSameNameHandle,
      } as unknown as FileSystemDirectoryHandle;

      let nextPicked = sameHandle;
      (globalThis as Record<string, unknown>).window = {
        showDirectoryPicker: async () => nextPicked,
      };

      // No prior handle -> changed is omitted (undefined)
      const first = await provider.selectRootDirectory();
      expect(first).toEqual({ success: true, displayPath: 'Noodle' });

      // Picking the exact same folder handle -> changed: false
      const second = await provider.selectRootDirectory();
      expect(second).toEqual({ success: true, displayPath: 'Noodle', changed: false });

      // Picking a different folder that happens to share the same name -> changed: true
      nextPicked = differentSameNameHandle;
      const third = await provider.selectRootDirectory();
      expect(third).toEqual({ success: true, displayPath: 'Noodle', changed: true });
    } finally {
      (globalThis as Record<string, unknown>).window = prevWin;
    }
  });

  it('openLocalFile refuses to create extension-origin blob URLs for active markup files (html/svg/xml/xhtml/mhtml)', async () => {
    const createObjectUrlSpy = jest.spyOn(URL, 'createObjectURL').mockReturnValue('blob:chrome-extension://test/1');
    const revokeObjectUrlSpy = jest.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});

    try {
      const makeHandleForFile = (file: File) => {
        const dirHandle = {
          name: 'Noodle',
          queryPermission: async () => 'granted',
          getDirectoryHandle: async () => dirHandle,
          getFileHandle: async () => ({
            getFile: async () => file,
          }),
        } as unknown as FileSystemDirectoryHandle;
        setMockDirectoryHandle(dirHandle);
      };

      const dangerousFiles = [
        new File(['<script>alert(1)</script>'], 'page.html', { type: 'text/html' }),
        new File(['<svg onload="alert(1)"/>'], 'diagram.svg', { type: 'image/svg+xml' }),
        new File(['<root/>'], 'feed.xml', { type: 'application/xml' }),
        new File(['<html/>'], 'doc.xhtml', { type: 'application/xhtml+xml' }),
        new File(['From: <>'], 'saved.mhtml', { type: 'multipart/related' }),
        new File(['<script>alert(1)</script>'], 'disguised.bin', { type: 'text/html' }),
      ];

      for (const file of dangerousFiles) {
        makeHandleForFile(file);
        const opened = await provider.openLocalFile({
          moodleFileId: `res:1:1:${file.name}`,
          relativePath: `Algo/${file.name}`,
          lastModified: 100,
        });
        expect(opened).toBe(false);
      }

      expect(createObjectUrlSpy).not.toHaveBeenCalled();
      expect(mockState.tabsCreated).toHaveLength(0);

      // Safe inline file (PDF) still opens via blob URL
      makeHandleForFile(new File(['%PDF-1.4'], 'slides.pdf', { type: 'application/pdf' }));
      const safeOpened = await provider.openLocalFile({
        moodleFileId: 'res:1:2:slides.pdf',
        relativePath: 'Algo/slides.pdf',
        lastModified: 100,
      });
      expect(safeOpened).toBe(true);
      expect(createObjectUrlSpy).toHaveBeenCalledTimes(1);
      expect(mockState.tabsCreated).toEqual(['blob:chrome-extension://test/1']);
    } finally {
      createObjectUrlSpy.mockRestore();
      revokeObjectUrlSpy.mockRestore();
    }
  });
});
