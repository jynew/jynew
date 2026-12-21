// Offline extraction only. Keep the server redistributable outside public/ and Steam depots.
import { copyFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const base = new URL('../../release/auto-chess-server/', import.meta.url);
mkdirSync(base, { recursive: true });
const redist = new URL('../../../jyx2/Assets/Plugins/Facepunch.Steamworks.2.3.2/redistributable_bin/linux64/libsteam_api.so', import.meta.url);
copyFileSync(redist, new URL('libsteam_api.so', base));
console.log(fileURLToPath(base));
