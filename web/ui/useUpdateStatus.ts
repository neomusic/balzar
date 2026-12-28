import { useEffect, useState } from 'react';
import type { UpdateStatus } from '../shared/model';
import { useApp } from './context';

/** Null in a copy that cannot update itself. */
export const useUpdateStatus = (): UpdateStatus | null => {
  const { api } = useApp();
  const [status, setStatus] = useState<UpdateStatus | null>(null);
  useEffect(() => api.updates?.subscribe(setStatus), [api]);
  return status;
};
