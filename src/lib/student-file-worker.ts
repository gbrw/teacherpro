import {readStudentFileDirect} from './student-file-core';
self.onmessage = async (event: MessageEvent<File>) => {
  try {
    self.postMessage({rows: await readStudentFileDirect(event.data)});
  } catch (e) {
    self.postMessage({
      error: e instanceof Error && ['FILE_LIMIT', 'ROW_LIMIT'].includes(e.message) ? e.message : 'INVALID_FILE',
    });
  }
};
