import { build } from 'esbuild';
import { mkdir, copyFile, appendFile } from 'node:fs/promises';

await mkdir('.local/apps-script', { recursive: true });
const outfile = '.local/apps-script/Code.gs';
await build({
  entryPoints: ['automation/main.ts'], outfile, platform: 'neutral',
  bundle: true, format: 'iife', globalName: 'ExpenseLedger', target: 'es2020',
  define: { 'globalThis.crypto': 'undefined' },
});
await appendFile(outfile, '\nfunction setupExpenseLedger() { return ExpenseLedger.setup(); }\nfunction scheduledExpenseLedger() { return ExpenseLedger.scheduled(); }\nfunction backUpExpenseLedgerNow() { return ExpenseLedger.scheduled(true); }\nfunction prepareExpenseLedgerDownload() { return ExpenseLedger.prepareDownload(); }\n');
await copyFile('automation/appsscript.json', '.local/apps-script/appsscript.json');
