import { solveTeams, type TeamInput, type Settings } from '../team-matching';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import { solve, summarize, type Config, type Input, type Pair } from '../matching';
import { fail } from '../../utils/validation';

type Job = { input: Input; settings: Config; locked: Pair[] };
type Result = { pairs: Pair[]; stats: ReturnType<typeof summarize> };

if (!isMainThread && parentPort && require.main === module) {
  try {
    if (workerData.kind === 'teams') {
      parentPort.postMessage(solveTeams(workerData.input, workerData.config));
    } else {
      const { input, settings, locked }: Job = workerData;
      const pairs = solve(input, settings, locked);
      parentPort.postMessage({ pairs, stats: summarize(input, settings, pairs) });
    }
  } catch (error) {
    if (error instanceof Error && 'status' in error && error.status === 409) {
      parentPort.postMessage({ conflict: error.message });
    } else throw error;
  }
}

let running = 0;
export async function runPreview(input: Input, settings: Config, locked: Pair[]) {
  return runWorker<Result>({ input, settings, locked });
}
export function runTeamPreview(input: TeamInput, config: Settings) {
  return runWorker<ReturnType<typeof solveTeams>>({ kind: 'teams', input, config });
}
async function runWorker<T extends object>(
  workerData: Job | { kind: 'teams'; input: TeamInput; config: Settings },
) {
  if (running >= 2) fail('Đang xử lý hai lượt ghép. Vui lòng thử lại sau.', 409);
  running++;
  try {
    return await new Promise<T>((resolve, reject) => {
      const worker = new Worker(__filename, { workerData });
      const timer = setTimeout(() => {
        reject(
          Object.assign(new Error('Lượt ghép vượt thời gian xử lý. Hãy thử thuật toán khác.'), {
            status: 409,
          }),
        );
        void worker.terminate();
      }, 35000);
      worker.once('message', (result: T | { conflict: string }) => {
        clearTimeout(timer);
        if ('conflict' in result)
          reject(Object.assign(new Error(result.conflict), { status: 409 }));
        else resolve(result);
      });
      worker.once('error', reject);
      worker.once('exit', (code) => {
        clearTimeout(timer);
        if (worker.listenerCount('message'))
          reject(new Error('Matching worker stopped without a result: ' + code));
      });
    });
  } finally {
    running--;
  }
}
