import type { EditorBehaviour } from './model';

export interface MessageCheck {
  subjectLength: number;
  subjectTooLong: boolean;
  longBodyLines: number[];
}

/** Line numbers are 1-based and count the subject as line 1. */
export function checkMessage(message: string, editor: EditorBehaviour): MessageCheck {
  const [subject = '', ...rest] = message.split(/\r?\n/);
  const longBodyLines = rest.flatMap((line, i) => (line.length > editor.bodyLineLimit ? [i + 2] : []));
  return { subjectLength: subject.length, subjectTooLong: subject.length > editor.subjectLimit, longBodyLines };
}
