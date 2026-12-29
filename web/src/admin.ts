import { ref } from 'vue';
import { ApiError, messageOf } from './api';

export const session = ref<'checking' | 'out' | 'in'>('checking');

/** Executa uma ação mostrando o andamento e o erro; sessão vencida volta para o login. */
export function useAction() {
  const busy = ref(false);
  const error = ref('');
  async function run(action: () => Promise<void>): Promise<boolean> {
    busy.value = true;
    error.value = '';
    try {
      await action();
      return true;
    } catch (e) {
      if (e instanceof ApiError && e.code === 'unauthenticated') session.value = 'out';
      else error.value = messageOf(e);
      return false;
    } finally {
      busy.value = false;
    }
  }
  return { busy, error, run };
}
