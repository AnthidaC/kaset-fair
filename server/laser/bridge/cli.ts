import 'dotenv/config';
import { createLaserBridgeServer } from './bridgeServer.js';

async function main() {
  const port = Number(process.env.BRIDGE_PORT) || 3880;
  const host = process.env.BRIDGE_HOST || '127.0.0.1';
  const watchdogMs = Number(process.env.BRIDGE_WATCHDOG_MS) || 0;

  const bridge = await createLaserBridgeServer({
    port,
    host,
    watchdogTimeoutMs: watchdogMs,
  });

  console.log('\n  ============================================================');
  console.log('  WoodLaser Local Laser Bridge Agent v6.2');
  console.log(`  Bridge URL:     http://${bridge.host}:${bridge.port}`);
  console.log(`  Pairing Token:  ${bridge.pairingToken}`);
  console.log('  (นำ Bridge URL และ Pairing Token นี้ไปกรอกในหน้า Laser Studio v2)');
  console.log('  ============================================================\n');

  const shutdown = async () => {
    console.log('\nShutting down Local Laser Bridge cleanly (sending E-STOP M5 S0)...');
    bridge.controller.estop('Bridge CLI shutting down');
    await bridge.close();
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown());
  process.on('SIGTERM', () => void shutdown());
}

main().catch((err) => {
  console.error('Failed to start Local Laser Bridge Agent:', err);
  process.exit(1);
});
