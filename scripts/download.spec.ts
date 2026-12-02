/**********************************************************************
 * Copyright (C) 2026 Red Hat, Inc.
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 * http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 *
 * SPDX-License-Identifier: Apache-2.0
 ***********************************************************************/

import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';

import AdmZip from 'adm-zip';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import socktainerVersions from '../socktainer-versions.json';
import { Downloader } from './download';

vi.mock(import('node:fs'));
// adm-zip exports a factory, not a class, so an automock would have no extractAllTo
vi.mock(import('adm-zip'), () => {
  const MockAdmZip = vi.fn();
  MockAdmZip.prototype.extractAllTo = vi.fn();
  return { default: MockAdmZip };
});

const archive = Buffer.from('socktainer archive');
const archiveSha256 = createHash('sha256').update(archive).digest('hex');
const outputDir = '/out';
const zipPath = path.join(outputDir, 'socktainer.zip');
const url = 'https://github.com/socktainer/socktainer/releases/download/v1.0.0/socktainer.zip';

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal('fetch', vi.fn());
  vi.mocked(fs.existsSync).mockReturnValue(true);
});

describe('socktainer-versions.json', () => {
  it.each(Object.entries(socktainerVersions))(
    'should have a SHA-256 checksum for Apple container %s',
    (_containerVersion, entry) => {
      expect.assertions(1);

      expect(entry.sha256).toMatch(/^[\da-f]{64}$/);
    },
  );
});

describe('downloadAndExtract', () => {
  it('should write and extract the archive when the checksum matches', async () => {
    expect.assertions(6);

    vi.mocked(fetch).mockResolvedValue(new Response(archive));

    await new Downloader().downloadAndExtract('v1.0.0', archiveSha256, outputDir);

    expect(fetch).toHaveBeenCalledWith(url);
    expect(fs.promises.writeFile).toHaveBeenCalledWith(zipPath, archive);
    expect(AdmZip).toHaveBeenCalledWith(zipPath);
    expect(AdmZip.prototype.extractAllTo).toHaveBeenCalledWith(outputDir, true);
    expect(fs.promises.unlink).toHaveBeenCalledWith(zipPath);
    expect(fs.promises.chmod).toHaveBeenCalledWith(path.join(outputDir, 'socktainer'), 0o755);
  });

  it('should reject a mismatching archive without writing or extracting anything', async () => {
    expect.assertions(3);

    vi.mocked(fetch).mockResolvedValue(new Response(archive));
    const expected = '0'.repeat(64);

    await expect(new Downloader().downloadAndExtract('v1.0.0', expected, outputDir)).rejects.toThrow(
      `Checksum mismatch for ${url}: expected SHA-256 ${expected}, got ${archiveSha256}`,
    );

    expect(fs.promises.writeFile).not.toHaveBeenCalled();
    expect(AdmZip).not.toHaveBeenCalled();
  });

  it('should fail when the download is not successful', async () => {
    expect.assertions(2);

    vi.mocked(fetch).mockResolvedValue(new Response(undefined, { status: 404 }));

    await expect(new Downloader().downloadAndExtract('v1.0.0', archiveSha256, outputDir)).rejects.toThrow(
      `Failed to download ${url} (404)`,
    );

    expect(fs.promises.writeFile).not.toHaveBeenCalled();
  });
});
