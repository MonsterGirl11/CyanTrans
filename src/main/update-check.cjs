'use strict';

const fs = require('node:fs');
const path = require('node:path');
const https = require('node:https');

function compareVersions(current, latest) {
  const parse = (value) =>
    String(value || '')
      .replace(/^v/iu, '')
      .split(/[.+-]/u)
      .slice(0, 3)
      .map((part) => Number.parseInt(part, 10) || 0);
  const left = parse(current);
  const right = parse(latest);
  for (let index = 0; index < 3; index += 1) {
    if (right[index] > left[index]) return 1;
    if (right[index] < left[index]) return -1;
  }
  return 0;
}

function requestJson(url, { timeoutMs = 15000, headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    let parsed;
    try {
      parsed = new URL(url);
    } catch {
      reject(new Error('更新地址无效。'));
      return;
    }
    const request = https.request(
      parsed,
      {
        method: 'GET',
        timeout: timeoutMs,
        headers: { 'User-Agent': 'CyanTrans-Updater', ...headers },
      },
      (response) => {
        const chunks = [];
        response.on('data', (chunk) => chunks.push(chunk));
        response.on('end', () => {
          if (response.statusCode < 200 || response.statusCode >= 300) {
            reject(new Error(`HTTP ${response.statusCode}`));
            return;
          }
          try {
            resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
          } catch {
            reject(new Error('更新接口返回的不是 JSON。'));
          }
        });
        response.on('error', reject);
      },
    );
    request.on('timeout', () => request.destroy(new Error('检查更新超时。')));
    request.on('error', (error) => reject(new Error(`检查更新失败：${error.message}`)));
    request.end();
  });
}

async function checkForUpdate({ repo, currentVersion, timeoutMs = 15000 }) {
  const normalized = String(repo || '').replace(/^https?:\/\/[^/]+\//iu, '').replace(/\/+$/u, '');
  if (!normalized || normalized.split('/').length < 2) {
    return { available: false, error: '未配置更新仓库。' };
  }
  try {
    const release = await requestJson(
      `https://api.github.com/repos/${normalized}/releases/latest`,
      { timeoutMs, headers: { Accept: 'application/vnd.github+json' } },
    );
    const latest = String(release.tag_name || '').replace(/^v/iu, '');
    const asset =
      (release.assets || []).find(
        (item) => /\.exe$/iu.test(String(item.name || '')) && /win/iu.test(String(item.name || '')),
      ) || (release.assets || []).find((item) => /\.exe$/iu.test(String(item.name || '')));
    return {
      available: compareVersions(currentVersion, latest) > 0 && Boolean(asset),
      latest,
      url: release.html_url || '',
      notes: release.body || '',
      assetUrl: asset?.browser_download_url || '',
      assetName: asset?.name || '',
      assetSize: Number(asset?.size) || 0,
      error: null,
    };
  } catch (error) {
    return { available: false, error: error.message };
  }
}

function downloadToFile(url, destination, { onProgress, timeoutMs = 60000 } = {}) {
  return new Promise((resolve, reject) => {
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    const file = fs.createWriteStream(destination);
    const follow = (target, redirects) => {
      if (redirects > 5) {
        file.destroy();
        reject(new Error('更新下载重定向次数过多。'));
        return;
      }
      let parsed;
      try {
        parsed = new URL(target);
      } catch {
        file.destroy();
        reject(new Error('更新下载地址无效。'));
        return;
      }
      const request = https.request(
        parsed,
        { method: 'GET', timeout: timeoutMs, headers: { 'User-Agent': 'CyanTrans-Updater' } },
        (response) => {
          if (response.statusCode >= 300 && response.statusCode < 400 && response.headers.location) {
            follow(new URL(response.headers.location, target).toString(), redirects + 1);
            return;
          }
          if (response.statusCode < 200 || response.statusCode >= 300) {
            file.destroy();
            reject(new Error(`下载失败（HTTP ${response.statusCode}）。`));
            return;
          }
          const total = Number(response.headers['content-length']) || 0;
          let received = 0;
          response.on('data', (chunk) => {
            received += chunk.length;
            if (typeof onProgress === 'function') onProgress({ received, total });
          });
          response.on('end', () => {
            file.end();
            resolve({ destination, size: received });
          });
          response.on('error', (error) => {
            file.destroy();
            reject(error);
          });
          response.pipe(file);
        },
      );
      request.on('timeout', () => request.destroy(new Error('下载更新超时。')));
      request.on('error', (error) => {
        file.destroy();
        reject(error);
      });
      request.end();
    };
    file.on('error', (error) => {
      file.destroy();
      reject(error);
    });
    follow(url, 0);
  });
}

module.exports = { checkForUpdate, compareVersions, downloadToFile };
