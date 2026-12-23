// Turns Liam's own task list page (the Claude artifact, saved as embed/veruca-tasks.src.html)
// into the version that runs inside the Command Center. The page itself is not rewritten:
// only where its data comes from. To update after the page changes: save the new page over
// embed/veruca-tasks.src.html and run: node scripts/embed-tasks.mjs
import { readFileSync, writeFileSync } from 'node:fs';
let s = readFileSync('embed/veruca-tasks.src.html', 'utf8');
const swap = (a, b) => { if (s.split(a).length !== 2) throw new Error('page changed, cannot find: ' + a.slice(0, 80)); s = s.replace(a, () => b); };
s = s.replace(/<script type="module">const h=self\.claude\?\.hot[\s\S]*?<\/script>\s*/, '');
swap('<html lang="en">', '<html lang="en" data-theme="dark">');
swap('</head>', '<style>#resync{display:none}body{min-height:100vh}</style>\n<script>\n' + readFileSync('embed/shim.js', 'utf8') + '\n</script>\n</head>');
swap('    if (syncing || !(db && mcp && sample) || !loaded) return;\n', `    if (syncing || !(db && mcp && sample) || !loaded) return;
    syncing = true; syncNote = ""; renderSync();
    try { var got = await window.__cc.intake(); syncNote = got.added ? got.added + " new" : "nothing new"; }
    catch (e) { syncNote = "could not check (" + String((e && e.message) || e).slice(0, 80) + ")"; }
    syncing = false; renderSync(); return;
`);
writeFileSync('lib/verucaPage.js', '// Built by scripts/embed-tasks.mjs. Do not edit by hand.\nexport default ' + JSON.stringify(s) + ';\n');
console.log('built', s.length);
