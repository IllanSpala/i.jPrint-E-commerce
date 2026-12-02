import { supabase } from '../supabase';
import { createCreDb } from './client.js';

export {
  CRE_MEDIA_BUCKET,
  TABLE_STORES,
  createCreDb,
  filamentToRow,
  rowToFilament,
} from './client.js';

export const creDb = createCreDb(supabase);
