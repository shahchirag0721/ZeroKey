import axios from 'axios';

// A lost response can follow a successful transaction. Reconcile through the
// authorized read path, with no replay of the mutation.
export async function requestWithCommitReadback<T>(options: {
  commit: () => Promise<T>;
  readback: () => Promise<T>;
  checkScope: () => void;
  uncertainMessage: string;
  readbackOnUnclassifiedError?: boolean;
}): Promise<T> {
  const { commit, readback, checkScope, uncertainMessage, readbackOnUnclassifiedError = false } = options;
  checkScope();
  let result: T;
  try {
    result = await commit();
  } catch (error) {
    checkScope();
    if (axios.isCancel(error) || (axios.isAxiosError(error)
      ? Boolean(error.response && error.response.status < 500) : !readbackOnUnclassifiedError)) throw error;
    try {
      result = await readback();
    } catch (readbackError) {
      checkScope();
      if (axios.isCancel(readbackError) || (axios.isAxiosError(readbackError) && readbackError.response?.status === 429)) {
        throw readbackError;
      }
      throw new Error(uncertainMessage);
    }
  }
  checkScope();
  return result;
}
