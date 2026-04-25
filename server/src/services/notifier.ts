import nodemailer from 'nodemailer'

import { config, getConfigStatus } from '../config.js'
import { type HotItemRecord, type MonitorTarget } from '../types.js'

const configStatus = getConfigStatus()

const transporter = configStatus.smtpReady
  ? nodemailer.createTransport({
      host: config.smtpHost,
      port: config.smtpPort,
      secure: config.smtpSecure,
      auth: {
        user: config.smtpUser,
        pass: config.smtpPass,
      },
    })
  : null

export async function sendEmailNotification(item: HotItemRecord, emailTo?: string | null): Promise<boolean> {
  const recipient = emailTo?.trim() || config.defaultAlertEmailTo
  if (!transporter || !recipient) {
    return false
  }

  await transporter.sendMail({
    from: config.smtpFrom,
    to: recipient,
    subject: `[热点雷达] ${item.title}`,
    text: [
      `监控目标：${item.queryLabel}`,
      `来源：${item.source}`,
      `AI 摘要：${item.summary}`,
      `判定依据：${item.reason}`,
      `相关度：${item.relevanceScore}`,
      `真实性：${item.authenticityScore}`,
      `原始链接：${item.url}`,
    ].join('\n'),
  })

  return true
}

export async function sendEmailDigestNotification(
  target: MonitorTarget,
  items: HotItemRecord[],
  emailTo?: string | null,
): Promise<boolean> {
  const recipient = emailTo?.trim() || config.defaultAlertEmailTo
  if (!transporter || !recipient || items.length === 0) {
    return false
  }

  const subject = `[热点雷达] ${target.label} 本轮发现 ${items.length} 条需告警热点`
  const lines = [
    `监控目标：${target.label}`,
    `本轮需告警热点：${items.length} 条`,
    '',
    ...items.flatMap((item, index) => [
      `${index + 1}. ${item.title}`,
      `来源：${item.source}`,
      `摘要：${item.summary}`,
      `判定依据：${item.reason}`,
      `相关度：${item.relevanceScore} | 真实性：${item.authenticityScore} | 紧急值：${item.urgency}`,
      `原始链接：${item.url}`,
      '',
    ]),
  ]

  await transporter.sendMail({
    from: config.smtpFrom,
    to: recipient,
    subject,
    text: lines.join('\n'),
  })

  return true
}