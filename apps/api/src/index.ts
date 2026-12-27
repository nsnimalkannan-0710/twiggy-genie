import 'dotenv/config';
import { createApp } from './app.js';
import { config } from './config.js';
import { prisma } from './db.js';
import { startOrderSimulator } from './services/simulator.js';

const app = createApp();
const server = app.listen(config.port, () => {
  console.log(`Twiggy Genie API listening on http://localhost:${config.port}`);
  console.log(`Streamable HTTP MCP endpoint ready at http://localhost:${config.port}/mcp`);
});

const simulatorTimer = config.simulatorEnabled
  ? startOrderSimulator(config.simulatorIntervalMs, prisma)
  : null;

async function shutdown() {
  if (simulatorTimer) clearInterval(simulatorTimer);
  server.close();
  await prisma.$disconnect();
  process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
