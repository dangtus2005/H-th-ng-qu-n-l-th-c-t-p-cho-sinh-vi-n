import { fail } from '../utils/validation';
import { matchingModel } from './matching/model';
import { optimize } from './matching/optimal';
import { propose } from './matching/proposals';
import type { Config, Input, Pair } from './matching/types';

export { matchingModel } from './matching/model';
export { summarize } from './matching/statistics';
export { algorithms, criteria, type Config, type Input, type Pair } from './matching/types';

export function solve(input: Input, config: Config, locked: Pair[]) {
  const model = matchingModel(input, config);
  if (!model.fits(locked))
    fail('Cặp khóa không còn hợp lệ. Bỏ khóa hoặc chỉnh lại trước khi chạy.', 409);
  const result =
    config.algorithm === 'OPTIMAL'
      ? optimize(model, locked)
      : propose(model, config.algorithm, locked);
  if (!model.fits(result)) throw new Error('Kết quả ghép vi phạm hạn mức');
  return result;
}
