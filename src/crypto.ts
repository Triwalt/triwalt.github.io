import { createCipheriv, pbkdf2Sync, randomBytes } from 'node:crypto';

export interface EncryptedPayload {
  v: 1;
  iter: number;
  salt: string;
  iv: string;
  data: string; // ciphertext + 16-byte GCM auth tag (WebCrypto AES-GCM 格式)
}

const ITERATIONS = 120_000;

/**
 * 构建期使用 PBKDF2-SHA256 + AES-256-GCM 加密文章正文 HTML。
 * 输出格式可直接由浏览器 Web Crypto API 解密，口令与明文均不会出现在静态产物中。
 */
export function encryptHtml(html: string, passcode: string): string {
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const key = pbkdf2Sync(passcode, salt, ITERATIONS, 32, 'sha256');
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([cipher.update(html, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  const payload: EncryptedPayload = {
    v: 1,
    iter: ITERATIONS,
    salt: salt.toString('base64'),
    iv: iv.toString('base64'),
    data: Buffer.concat([enc, tag]).toString('base64'),
  };
  return JSON.stringify(payload);
}
