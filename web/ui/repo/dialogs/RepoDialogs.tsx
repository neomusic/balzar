import { useRepo } from '../RepoProvider';
import { CheckoutDialog } from './CheckoutDialog';
import { CreateBranchDialog } from './CreateBranchDialog';
import { MergeDialog } from './MergeDialog';
import { PickDialog } from './PickDialog';
import { RebaseDialog } from './RebaseDialog';
import { SwitchDialog } from './SwitchDialog';

export const RepoDialogs = () => {
  const { dialog, setDialog } = useRepo();
  const close = () => setDialog(null);

  switch (dialog?.kind) {
    case 'switch':
      return <SwitchDialog target={dialog.target} preview={dialog.preview} blocked={dialog.blocked} then={dialog.then} onClose={close} />;
    case 'merge':
      return <MergeDialog source={dialog.source} into={dialog.into} onClose={close} />;
    case 'rebase':
      return <RebaseDialog onto={dialog.onto} branch={dialog.branch} onClose={close} />;
    case 'pick':
      return (
        <PickDialog
          action={dialog.action}
          commits={dialog.commits}
          branch={dialog.branch}
          noCommit={dialog.noCommit}
          conflicts={dialog.conflicts}
          onClose={close}
        />
      );
    case 'checkout':
      return <CheckoutDialog onClose={close} />;
    case 'create-branch':
      return <CreateBranchDialog checkout={dialog.checkout} onClose={close} />;
    default:
      return null;
  }
};
