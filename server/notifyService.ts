export interface OrderReadyNotifyPayload {
  id: string;
  queueNo: string;
  customerName: string;
  woodShape: string;
  publicToken?: string;
}

export async function notifyOrderReady(order: OrderReadyNotifyPayload): Promise<void> {
  const webhookUrl = (process.env.ORDER_READY_WEBHOOK_URL || '').trim();
  const lineToken = (process.env.LINE_CHANNEL_ACCESS_TOKEN || '').trim();
  const lineTo = (process.env.LINE_NOTIFY_TO || '').trim();

  const tasks: Array<Promise<unknown>> = [];

  if (webhookUrl) {
    tasks.push(
      fetch(webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          event: 'order.ready',
          queueNo: order.queueNo,
          orderId: order.id,
          customerName: order.customerName,
          woodShape: order.woodShape,
          publicToken: order.publicToken,
          at: new Date().toISOString(),
        }),
      }).catch(() => {}),
    );
  }

  if (lineToken && lineTo) {
    const messageText = `คิว ${order.queueNo} (${order.woodShape}) ของคุณ ${order.customerName} ยิงเลเซอร์เสร็จพร้อมรับแล้วครับ!`;
    tasks.push(
      fetch('https://api.line.me/v2/bot/message/push', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${lineToken}`,
        },
        body: JSON.stringify({
          to: lineTo,
          messages: [{ type: 'text', text: messageText }],
        }),
      }).catch(() => {}),
    );
  }

  if (tasks.length > 0) {
    await Promise.allSettled(tasks);
  }
}
