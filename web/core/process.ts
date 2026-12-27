import { native, type Env, type ProcessOutput } from './native';

/** For a command that reports as it goes and can be cancelled by its id. */
export interface ProcessStream {
  id: string;
  onStderr: (chunk: string) => void;
}

export interface RunOptions {
  cwd?: string;
  env?: Env;
  input?: string;
  timeoutMs?: number;
  /** Lifts the time limit and takes no input. */
  stream?: ProcessStream;
}

export type RunResult = ProcessOutput;

export type Runner = (command: string, args: readonly string[], options: RunOptions) => Promise<RunResult>;

let runner: Runner = (command, args, options) =>
  options.stream
    ? native.runCancellable(options.stream.id, command, args, { cwd: options.cwd, env: options.env, onStderr: options.stream.onStderr })
    : native.run(command, args, { cwd: options.cwd, env: options.env, stdin: options.input, timeoutMs: options.timeoutMs });

/** Tests swap in a Bun.spawn runner so the core runs against a real git in a temp folder. */
export const setRunner = (next: Runner): void => {
  runner = next;
};

export const run = (command: string, args: readonly string[], options: RunOptions = {}): Promise<RunResult> =>
  runner(command, args, options);
