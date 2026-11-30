import nodemailer from 'nodemailer'
import config from './config.js'

let transporter = null
function getTransporter() {
  if (transporter) return transporter
  const { host, port, secure, user, pass } = config.smtp
  if (!user || !pass) throw new Error('SMTP_NOT_CONFIGURED')
  transporter = nodemailer.createTransport({
    host, port, secure,
    auth: { user, pass },
    pool: true,
    connectionTimeout: 12000,
    greetingTimeout: 12000,
    socketTimeout: 20000,
  })
  return transporter
}

export function smtpConfigured() {
  return Boolean(config.smtp.user && config.smtp.pass)
}

export async function sendCodeEmail(to, code, purpose = 'register') {
  const t = getTransporter()
  const title = purpose === 'reset' ? '重置密码验证码' : '注册验证码'
  const html = `
  <div style="font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,'PingFang SC','Microsoft YaHei',sans-serif;max-width:520px;margin:0 auto;padding:28px;background:#f6f8ff;border-radius:16px">
    <h2 style="color:#203fe0;margin:0 0 6px">British Flow Through</h2>
    <p style="color:#475467;margin:0 0 20px">英语学习平台 · ${title}</p>
    <div style="background:#fff;border-radius:12px;padding:24px;text-align:center;box-shadow:0 6px 24px -12px rgba(32,63,224,.35)">
      <p style="color:#344054;margin:0 0 10px">你的${title}是</p>
      <div style="font-size:34px;font-weight:800;letter-spacing:8px;color:#111827">${code}</div>
      <p style="color:#98a2b3;font-size:13px;margin:14px 0 0">验证码 10 分钟内有效，请勿泄露给他人。</p>
    </div>
    <p style="color:#98a2b3;font-size:12px;margin-top:20px">若非本人操作，请忽略本邮件。</p>
  </div>`
  return t.sendMail({
    from: `"${config.smtp.fromName}" <${config.smtp.user}>`,
    to,
    subject: `【British Flow Through】${title} ${code}`,
    html,
    text: `你的${title}是 ${code}，10 分钟内有效。`,
  })
}
