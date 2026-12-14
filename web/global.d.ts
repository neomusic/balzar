// `process.env.NODE_ENV` is replaced with a string literal by esbuild's `define`; this only
// satisfies the type checker, since nothing injects a real `process` global.
declare const process: { env: { NODE_ENV: string } };
