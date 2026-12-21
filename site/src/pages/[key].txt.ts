import { INDEXNOW_KEY } from '../indexnow.mjs';
export const getStaticPaths = () => [{ params: { key: INDEXNOW_KEY } }];
export const GET = () => new Response(INDEXNOW_KEY);
