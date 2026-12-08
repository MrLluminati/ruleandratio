import {makeWorker} from './auth-worker.mjs';
import {createPortalRuntime} from './portal-runtime.mjs';
import readerContext from '../publishing/.generated/reader-context.mjs';
export default makeWorker({portalRuntime:env=>createPortalRuntime(env,readerContext)});
