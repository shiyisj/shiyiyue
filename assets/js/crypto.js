/* ============================================================
   加密工具：PBKDF2-SHA256 派生 + AES-256-GCM 加解密
   密码从不存储，仓库里只有盐、迭代次数和密文。
   ============================================================ */

window.WB = window.WB || {};

WB.crypto = (function () {
  "use strict";

  const enc = new TextEncoder();
  const dec = new TextDecoder();
  const ITER = 310000;
  const VERIFIER = "wuhuobin-admin-v1";

  function bytesToB64(bytes) {
    const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    let str = "";
    const chunk = 0x8000;
    for (let i = 0; i < arr.length; i += chunk) {
      str += String.fromCharCode.apply(null, arr.subarray(i, i + chunk));
    }
    return btoa(str);
  }

  function b64ToBytes(b64) {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  function randomSalt() {
    return crypto.getRandomValues(new Uint8Array(16));
  }

  async function deriveKey(password, saltB64, iterations) {
    const base = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, [
      "deriveKey",
    ]);
    return crypto.subtle.deriveKey(
      {
        name: "PBKDF2",
        salt: b64ToBytes(saltB64),
        iterations: iterations || ITER,
        hash: "SHA-256",
      },
      base,
      { name: "AES-GCM", length: 256 },
      true,
      ["encrypt", "decrypt"]
    );
  }

  async function seal(key, value) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = await crypto.subtle.encrypt(
      { name: "AES-GCM", iv },
      key,
      enc.encode(JSON.stringify(value))
    );
    return { iv: bytesToB64(iv), ct: bytesToB64(ct) };
  }

  async function open(key, ivB64, ctB64) {
    const plain = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: b64ToBytes(ivB64) },
      key,
      b64ToBytes(ctB64)
    );
    return JSON.parse(dec.decode(plain));
  }

  /** 校验密码：能解开 verifier 即为正确 */
  async function verifyPassword(password, auth) {
    const key = await deriveKey(password, auth.salt, auth.iter);
    try {
      const text = await open(key, auth.verifier.iv, auth.verifier.ct);
      if (text !== VERIFIER) throw new Error("verifier mismatch");
      return key;
    } catch {
      throw new Error("密码不正确");
    }
  }

  /** 生成全新的 auth 结构（首次初始化 / 修改密码） */
  async function createAuth(password) {
    const salt = randomSalt();
    const saltB64 = bytesToB64(salt);
    const key = await deriveKey(password, saltB64, ITER);
    const verifier = await seal(key, VERIFIER);
    return {
      key,
      auth: {
        v: 1,
        alg: "PBKDF2-SHA256 · AES-256-GCM",
        iter: ITER,
        salt: saltB64,
        verifier,
        updated: new Date().toISOString(),
      },
    };
  }

  /** 用当前 key 加密私密内容 */
  async function sealVault(key, saltB64, data) {
    return {
      v: 1,
      alg: "PBKDF2-SHA256 · AES-256-GCM",
      iter: ITER,
      salt: saltB64,
      ...(await seal(key, data)),
      updated: new Date().toISOString(),
    };
  }

  /** 导出原始 key，用于同一标签页内刷新后免密 */
  async function exportKey(key) {
    return bytesToB64(await crypto.subtle.exportKey("raw", key));
  }

  async function importKey(rawB64) {
    return crypto.subtle.importKey(
      "raw",
      b64ToBytes(rawB64),
      { name: "AES-GCM" },
      true,
      ["encrypt", "decrypt"]
    );
  }

  return {
    ITER,
    bytesToB64,
    b64ToBytes,
    deriveKey,
    seal,
    open,
    verifyPassword,
    createAuth,
    sealVault,
    exportKey,
    importKey,
  };
})();
