import { useRepo } from '../RepoProvider';
import { CheckoutDialog } from './CheckoutDialog';
import { CreateBranchDialog } from './CreateBranchDialog';
import { SwitchDialog } from './SwitchDialog';

export const RepoDialogs = () => {
  const { dialog, setDialog } = useRepo();
  const close = () => setDialog(null);

  switch (dialog?.kind) {
    case 'switch':
      return <SwitchDialog target={dialog.target} preview={dialog.preview} blocked={dialog.blocked} onClose={close} />;
    case 'checkout':
      return <CheckoutDialog onClose={close} />;
    case 'create-branch':
      return <CreateBranchDialog checkout={dialog.checkout} onClose={close} />;
    default:
      return null;
  }
};
