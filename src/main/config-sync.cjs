'use strict';

const http = require('node:http');
const https = require('node:https');

function normalizeWebdavUrl(value) {
  let url = String(value || '').trim();
  if (!url) return '';
  if (!/^https?:\/\//iu.test(url)) url = `https://${url}`;
  return url.replace(/\/+$/u, '');
}

function requestWebdav({ url, method = 'GET', body = null, user = '', pass = '', timeoutMs = 15000 }) {
  return new Promise((resolve, reject) => {
    let parsed;
    try {
      parsed = new URL(url);
    } catch {
      reject(new Error('WebDAV 地址无效。'));
      return;
    }
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      reject(new Error('WebDAV 地址仅支持 http/https。'));
      return;
    }
    const transport = parsed.protocol === 'https:' ? https : http;
    const headers = { 'User-Agent': 'CyanTrans' };
    if (user || pass) {
      headers.Authorization = `Basic ${Buffer.from(`${user}:${pass}`, 'utf8').toString('base64')}`;
    }
    if (body) headers['Content-Length'] = Buffer.byteLength(body);
    const request = transport.request(
      parsed,
      { method, headers, timeout: timeoutMs },
      (response) => {
        const chunks = [];
        response.on('data', (chunk) => chunks.push(chunk));
        response.on('end', () => {
          resolve({
            status: response.statusCode || 0,
            body: Buffer.concat(chunks).toString('utf8'),
          });
        });
        response.on('error', reject);
      },
    );
    request.on('timeout', () => request.destroy(new Error('WebDAV 请求超时。')));
    request.on('error', (error) => reject(new Error(`WebDAV 请求失败：${error.message}`)));
    if (body) request.write(body);
    request.end();
  });
}

function buildConfigBlob(settings, appVersion) {
  return {
    app: 'CyanTrans',
    format: 1,
    exportedAt: new Date().toISOString(),
    version: appVersion,
    settings,
  };
}

function parseConfigBlob(content) {
  let parsed;
  try {
    parsed = JSON.parse(String(content || ''));
  } catch {
    throw new Error('配置文件不是有效的 JSON。');
  }
  if (!parsed || typeof parsed !== 'object' || !parsed.settings || typeof parsed.settings !== 'object') {
    throw new Error('配置文件格式不正确（缺少 settings）。');
  }
  return parsed;
}

async function webdavUpload({ url, user, pass, payload, fileName = 'cyantrans-config.json' }) {
  const base = normalizeWebdavUrl(url);
  if (!base) throw new Error('请先填写 WebDAV 地址。');
  const response = await requestWebdav({
    url: `${base}/${fileName}`,
    method: 'PUT',
    body: JSON.stringify(payload, null, 2),
    user,
    pass,
  });
  if (response.status < 200 || response.status >= 300) {
    throw new Error(`WebDAV 上传失败（HTTP ${response.status}）。`);
  }
  return { status: response.status };
}

async function webdavDownload({ url, user, pass, fileName = 'cyantrans-config.json' }) {
  const base = normalizeWebdavUrl(url);
  if (!base) throw new Error('请先填写 WebDAV 地址。');
  const response = await requestWebdav({ url: `${base}/${fileName}`, method: 'GET', user, pass });
  if (response.status < 200 || response.status >= 300) {
    throw new Error(`WebDAV 下载失败（HTTP ${response.status}）。`);
  }
  return parseConfigBlob(response.body);
}

module.exports = {
  normalizeWebdavUrl,
  requestWebdav,
  buildConfigBlob,
  parseConfigBlob,
  webdavUpload,
  webdavDownload,
};
