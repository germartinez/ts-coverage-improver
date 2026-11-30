import { PACKAGE_MANAGERS } from './package-managers/index.js';
import type { TestSetup, TestTarget } from './test-setup.js';

const OUTPUT_ROOT = '/tmp/coverage';
const COVERAGE_PATTERNS = '**/*.{ts,tsx,mts,cts}';

export const UNCOVERED_LINES_SCRIPT = [
  'let out=null;',
  'try{',
  'const data=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"));out={};',
  'for(const[file,entry]of Object.entries(data)){',
  'const map=(entry&&entry.statementMap)||{},hits=(entry&&entry.s)||{},lines=new Map();',
  'for(const[id,loc]of Object.entries(map)){',
  'const line=loc&&loc.start&&loc.start.line;if(!Number.isSafeInteger(line)||line<1)continue;',
  'lines.set(line,Math.max(lines.get(line)??0,Number(hits[id])||0))}',
  'const ranges=[];',
  'for(const line of[...lines.keys()].filter((l)=>lines.get(l)===0).sort((a,b)=>a-b)){',
  'const last=ranges[ranges.length-1];if(last&&last[1]===line-1)last[1]=line;else ranges.push([line,line])}',
  'out[file]=ranges}',
  '}catch{out=null}',
  'console.log(JSON.stringify(out))',
].join('');

export const LOCKFILE_BEGIN = '__TS_COVERAGE_LOCKFILE_BEGIN__';
export const LOCKFILE_END = '__TS_COVERAGE_LOCKFILE_END__';

export function updatesLockfile(setup: TestSetup): boolean {
  return setup.manifestChanged && setup.lockfile !== null;
}

export const COREPACK_HOME = '/work/node_modules/.corepack';
const COREPACK_BINARIES = [
  ...new Set(Object.values(PACKAGE_MANAGERS).flatMap((manager) => manager.binaries)),
].join(' ');
const PACKAGE_MANAGER_WRAPPERS = [
  'mkdir -p /tmp/bin',
  `for m in ${COREPACK_BINARIES}; do printf '#!/bin/sh\\nexec corepack %s "$@"\\n' $m > /tmp/bin/$m && chmod +x /tmp/bin/$m; done`,
];

export function installScript(setup: TestSetup): string {
  const manager = PACKAGE_MANAGERS[setup.packageManager];
  const command = manager.installCommand(setup);
  const install = manager.corepack
    ? `${command}; corepack ${manager.command} --version > /dev/null`
    : command;
  const lockfile =
    updatesLockfile(setup) && setup.lockfile
      ? [
          `echo '${LOCKFILE_BEGIN}'`,
          `node -e 'process.stdout.write(require("fs").readFileSync(process.argv[1]).toString("base64"))' '${setup.lockfile}'`,
          'echo',
          `echo '${LOCKFILE_END}'`,
        ]
      : [];
  return ['set -e', install, ...lockfile].join('; ');
}

export function testScript(setup: TestSetup, begin: string, end: string): string {
  const build = setup.buildCommand ? [`${setup.buildCommand} > /tmp/build.log 2>&1`] : [];
  const runs = setup.targets.map(
    (target, index) => `(cd '${target.directory}' && ${testCommand(target, index)})`,
  );
  const printed = setup.targets.map((target, index) =>
    [
      `echo '${index === 0 ? '' : ','}{"directory":"${target.directory}","summary":'`,
      printFile(`${outputDir(index)}/coverage/coverage-summary.json`),
      `echo ',"results":'`,
      printFile(`${outputDir(index)}/results.json`),
      `echo ',"uncovered":'`,
      `node -e '${UNCOVERED_LINES_SCRIPT}' ${outputDir(index)}/coverage/coverage-final.json 2>/dev/null || echo null`,
      `echo '}'`,
    ].join('; '),
  );
  const packageManager = PACKAGE_MANAGERS[setup.packageManager].corepack
    ? [...PACKAGE_MANAGER_WRAPPERS, 'export PATH=/tmp/bin:/work/node_modules/.bin:$PATH']
    : ['export PATH=/work/node_modules/.bin:$PATH'];
  return [
    ...packageManager,
    `mkdir -p ${setup.targets.map((_, index) => outputDir(index)).join(' ')}`,
    ...build,
    ...runs,
    `echo '${begin}'`,
    `echo '{"runs":['`,
    ...printed,
    `echo ']}'`,
    `echo '${end}'`,
  ].join('; ');
}

function testCommand(target: TestTarget, index: number): string {
  const output = outputDir(index);
  const config = target.configPath ? [`--config ${target.configPath}`] : [];
  const command = [
    'jest --ci --watchAll=false --coverage',
    ...config,
    '--json',
    `--outputFile=${output}/results.json`,
    `'--collectCoverageFrom=${COVERAGE_PATTERNS}'`,
    "'--collectCoverageFrom=!**/node_modules/**'",
    "'--collectCoverageFrom=!**/*.d.{ts,mts,cts}'",
    '--coverageReporters=json-summary',
    '--coverageReporters=json',
    `--coverageDirectory=${output}/coverage`,
  ];
  return `PATH=$PWD/node_modules/.bin:$PATH ${command.join(' ')}`;
}

function outputDir(index: number): string {
  return `${OUTPUT_ROOT}/${index}`;
}

function printFile(file: string): string {
  return `cat ${file} 2>/dev/null || echo null`;
}
