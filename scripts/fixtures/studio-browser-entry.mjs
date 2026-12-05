// Test-only entry. Never deployed; route calls use synthetic browser fixtures.
export {editorialRoute} from '../../studio/editorial-workspace.mjs';
export default {fetch(){return new Response('Test bundle only',{status:404})}};
