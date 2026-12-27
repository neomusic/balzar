import { useRepo } from '../RepoProvider';
import { CheckoutDialog } from './CheckoutDialog';
import { ApplyPatchDialog } from './ApplyPatchDialog';
import { CreateBranchDialog } from './CreateBranchDialog';
import { CreateTagDialog } from './CreateTagDialog';
import { DeleteBranchDialog } from './DeleteBranchDialog';
import { PushDialog } from './PushDialog';
import { RenameBranchDialog } from './RenameBranchDialog';
import { UpstreamDialog } from './UpstreamDialog';
import { ForcePushDialog } from './ForcePushDialog';
import { EditCommitDialog } from './EditCommitDialog';
import { MergeDialog } from './MergeDialog';
import { PickDialog } from './PickDialog';
import { RebaseDialog } from './RebaseDialog';
import { ResetDialog } from './ResetDialog';
import { StashDialog } from './StashDialog';
import { StashNameDialog } from './StashNameDialog';
import { SwitchDialog } from './SwitchDialog';
import { WorktreeDialog } from './WorktreeDialog';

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
    case 'reset':
      return <ResetDialog branch={dialog.branch} target={dialog.target} onClose={close} />;
    case 'force-push':
      return <ForcePushDialog onClose={close} />;
    case 'stash':
      return <StashDialog paths={dialog.paths} onClose={close} />;
    case 'stash-name':
      return <StashNameDialog stash={dialog.stash} purpose={dialog.purpose} onClose={close} />;
    case 'checkout':
      return <CheckoutDialog onClose={close} />;
    case 'apply-patch':
      return <ApplyPatchDialog file={dialog.file} onClose={close} />;
    case 'push':
      return <PushDialog branch={dialog.branch} onClose={close} />;
    case 'edit-commit':
      return <EditCommitDialog action={dialog.action} commit={dialog.commit} onClose={close} />;
    case 'worktree':
      return <WorktreeDialog branch={dialog.branch} name={dialog.name} onClose={close} />;
    case 'rename-branch':
      return <RenameBranchDialog branch={dialog.branch} onClose={close} />;
    case 'upstream':
      return <UpstreamDialog branch={dialog.branch} onClose={close} />;
    case 'delete-branch':
      return <DeleteBranchDialog branch={dialog.branch} onClose={close} />;
    case 'create-tag':
      return <CreateTagDialog target={dialog.target} onClose={close} />;
    case 'create-branch':
      return <CreateBranchDialog checkout={dialog.checkout} start={dialog.start} name={dialog.name} onClose={close} />;
    default:
      return null;
  }
};
