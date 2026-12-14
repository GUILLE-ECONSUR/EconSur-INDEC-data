// Solo servidor: arma la especificación, ejecuta el binario X-13ARIMA-SEATS y lee sus tablas.
// Las configuraciones replican el script de referencia `desestacionalizar.py` de EconSur.
import { execFile } from 'node:child_process';
import { chmod, copyFile, mkdtemp, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { workingDays } from './dias-habiles';
import type { X13Request, X13Response } from './x13-config';

const MAX_LINE = 120; // X-13 rechaza líneas de más de 133 caracteres

export class X13Error extends Error {}

function block(tokens: string[]) {
  const lines: string[] = [];
  let line = '';
  for (const t of tokens) {
    if (line && line.length + t.length + 1 > MAX_LINE) { lines.push(line); line = t; }
    else line = line ? `${line} ${t}` : t;
  }
  if (line) lines.push(line);
  return lines.join('\n');
}

export function buildSpec({ freq, start, values, config: c }: X13Request) {
  const year = Math.floor(start / freq);
  const sub = (start % freq) + 1;
  const positive = values.every(v => v > 0);
  const transform = positive ? c.transform : 'none';
  const variables: string[] = [];
  let user = '';
  if (freq === 12 && c.days === 'ar') {
    // El regresor tiene que cubrir también los 12 meses de pronóstico.
    const days: string[] = [];
    for (let i = 0; i < values.length + 12; i++) {
      const d = workingDays(start + i);
      if (d === null) throw new X13Error('No hay calendario de feriados para ese período. Elegí "Sin efecto calendario".');
      days.push(String(d));
    }
    user = `user=(dact) usertype=(td) centeruser=seasonal\n data=(\n${block(days)}\n )`;
    if (transform === 'log') variables.push('lpyear');
  } else if (freq === 12 && c.days === 'td') variables.push('td');
  if (c.easter && freq === 12) variables.push('easter[8]');
  const regression = variables.length || user ? `regression{\n ${variables.length ? `variables=(${variables.join(' ')})` : ''}\n ${user}\n}\n` : '';
  const model = c.model === 'airline' ? 'arima{ model=(0 1 1)(0 1 1) }' : 'automdl{ }';
  const outliers = c.outliers ? 'outlier{ types=(ao ls tc) }\n' : '';
  const data = block(values.map(v => String(Number(v.toPrecision(8)))));
  return `series{\n title="serie"\n start=${year}.${sub}\n period=${freq}\n data=(\n${data}\n )\n}\n`
    + `transform{ function=${transform} }\n${regression}${model}\n${outliers}`
    + `forecast{ maxlead=${freq === 12 ? 12 : 4} }\n`
    + `x11{ seasonalma=${c.seasonal} trendma=${c.henderson} save=(d10 d11 d12) }\n`;
}

/** La subida por la web de GitHub pierde el permiso de ejecución: se copia a /tmp y se habilita. */
async function binary() {
  const source = process.env.X13_PATH || path.join(/* turbopackIgnore: true */ process.cwd(), 'bin', 'x13ashtml');
  const target = path.join(tmpdir(), 'series-ar-x13ashtml');
  const [a, b] = await Promise.all([stat(source).catch(() => null), stat(target).catch(() => null)]);
  if (!a) throw new X13Error('No se encontró el programa X-13 en el servidor (falta el archivo bin/x13ashtml en el repositorio).');
  if (!b || b.size !== a.size || !(b.mode & 0o100)) {
    const temporary = `${target}.${process.pid}.${Date.now()}`;
    await copyFile(source, temporary);
    await chmod(temporary, 0o755);
    await rename(temporary, target);
  }
  return target;
}

function readTable(text: string) {
  return text.split('\n').slice(2).map(line => line.trim().split(/\s+/)).filter(p => p.length >= 2).map(p => Number(p[1].replace('D', 'E')));
}

export async function runX13(request: X13Request): Promise<X13Response> {
  const spec = buildSpec(request);
  const program = await binary();
  const folder = await mkdtemp(path.join(tmpdir(), 'x13-'));
  try {
    await writeFile(path.join(folder, 'series.spc'), spec);
    const output = await new Promise<string>((resolve, reject) => {
      execFile(program, ['series', '-s'], { cwd: folder, timeout: 45_000, maxBuffer: 4_000_000 }, (error, stdout) => {
        if (error?.killed) reject(new X13Error('X-13 excedió el tiempo máximo de ejecución.'));
        // Ante un error de especificación X-13 puede salir con código distinto de cero; decide la tabla d11.
        else if (error && typeof error.code !== 'number') reject(new X13Error('No se pudo ejecutar X-13 en el servidor.'));
        else resolve(stdout);
      });
    });
    const file = (extension: string) => readFile(path.join(folder, `series.${extension}`), 'utf8').catch(() => '');
    const [d10, d11, d12, udg] = await Promise.all(['d10', 'd11', 'd12', 'udg'].map(file));
    const sa = readTable(d11);
    const tc = readTable(d12);
    const seasonal = readTable(d10);
    if (sa.length !== request.values.length || tc.length !== sa.length || !sa.every(Number.isFinite)) {
      const errors = (await readFile(path.join(folder, 'series_err.html'), 'utf8').catch(() => output))
        .replace(/<style[\s\S]*?<\/style>/g, '').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
      const at = errors.indexOf('ERROR');
      throw new X13Error(`X-13 no generó resultados; probá con el modelo Aerolínea en "Configuración de X-13". ${at >= 0 ? errors.slice(at, at + 300) : ''}`.trim());
    }
    const info = new Map(udg.split('\n').filter(l => l.includes(':')).map(l => [l.slice(0, l.indexOf(':')).trim(), l.slice(l.indexOf(':') + 1).trim()]));
    const chosen = info.get('aictrans') ?? '';
    const log = request.values.every(v => v > 0) && (request.config.transform === 'log' || /^log/i.test(chosen));
    return {
      sa, tc, seasonal,
      transform: log ? 'log (multiplicativo)' : 'sin transformación (aditivo)',
      model: info.get('finalmodel') || info.get('automdl.best5.mdl01') || (request.config.model === 'airline' ? '(0 1 1)(0 1 1)' : 'automático')
    };
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}
