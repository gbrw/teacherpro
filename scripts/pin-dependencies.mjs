import {readFile, writeFile} from 'node:fs/promises';
const packageFile = new URL('../package.json', import.meta.url);
const data = JSON.parse(await readFile(packageFile, 'utf8'));
for (const section of ['dependencies', 'devDependencies'])
  for (const name of Object.keys(data[section]))
    data[section][name] = JSON.parse(
      await readFile(new URL(`../node_modules/${name}/package.json`, import.meta.url), 'utf8')
    ).version;
await writeFile(packageFile, JSON.stringify(data, null, 2) + '\n');
