'use client';

import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { Screen } from '../../components/layout/screen';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import { Input } from '../../components/ui/input';
import { Select } from '../../components/ui/select';
import { useAppAuth } from '../../lib/app-auth';
import { useProject } from '../../lib/project-context';
import {
  createProjectInvite,
  getProjectUsers,
  removeProjectMember,
  revokeProjectInvite,
  updateProjectMemberRole,
  type ProjectUsersState,
} from '../../lib/backend';
import type { ProjectInvite, ProjectRole } from '../../types';

const roleOptions: Array<{ value: ProjectRole; label: string; hint: string }> = [
  { value: 'reviewer', label: 'Reviewer', hint: 'Read only' },
  { value: 'author', label: 'Author', hint: 'Only their own articles' },
  { value: 'editor', label: 'Editor', hint: 'All articles and publishing' },
  { value: 'admin', label: 'Admin', hint: 'Full project access' },
];

export function ProjectUsersPage() {
  const { activeProject } = useProject();
  const { user } = useAppAuth();
  const [loading, setLoading] = useState(true);
  const [state, setState] = useState<ProjectUsersState | null>(null);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<ProjectRole>('reviewer');
  const [submitting, setSubmitting] = useState(false);
  const [copiedLink, setCopiedLink] = useState('');

  const canManageUsers = state?.currentUserRole === 'admin';
  const activeRoleCopy = useMemo(
    () =>
      new Map(roleOptions.map((item) => [item.value, `${item.label} - ${item.hint}`])),
    [],
  );

  useEffect(() => {
    if (!activeProject) return;
    let cancelled = false;
    setLoading(true);
    getProjectUsers(activeProject.id)
      .then((next) => {
        if (!cancelled) setState(next);
      })
      .catch((error) => {
        if (!cancelled) toast.error(error instanceof Error ? error.message : 'Could not load project users');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeProject?.id]);

  async function refreshUsers() {
    if (!activeProject) return;
    const next = await getProjectUsers(activeProject.id);
    setState(next);
  }

  async function copyInviteLink(link: string) {
    try {
      await navigator.clipboard.writeText(link);
      setCopiedLink(link);
      toast.success('Invite link copied');
    } catch {
      toast.error('Could not copy invite link');
    }
  }

  async function handleInvite(withEmail: boolean) {
    if (!activeProject || !canManageUsers) return;
    const email = inviteEmail.trim();
    if (withEmail && !email) {
      toast.error('Enter an email address first.');
      return;
    }
    if (withEmail && user?.email && email.toLowerCase() === user.email.toLowerCase()) {
      toast.error('Do not invite yourself. Change your role directly from the user list instead.');
      return;
    }
    setSubmitting(true);
    try {
      const invite = await createProjectInvite(activeProject.id, {
        email: withEmail ? email : '',
        role: inviteRole,
      });
      setInviteEmail('');
      await refreshUsers();
      await copyInviteLink(invite.inviteLink);
      toast.success(withEmail ? 'Invite created for email' : 'Invite link created');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not create invite');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRoleChange(userId: string, role: ProjectRole) {
    if (!activeProject || !canManageUsers) return;
    try {
      await updateProjectMemberRole(activeProject.id, userId, role);
      await refreshUsers();
      toast.success('Role updated');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not update role');
    }
  }

  async function handleRemoveMember(userId: string) {
    if (!activeProject || !canManageUsers) return;
    try {
      await removeProjectMember(activeProject.id, userId);
      await refreshUsers();
      toast.success('User removed');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not remove user');
    }
  }

  async function handleRevokeInvite(inviteId: string) {
    if (!activeProject || !canManageUsers) return;
    try {
      await revokeProjectInvite(activeProject.id, inviteId);
      await refreshUsers();
      toast.success('Invite revoked');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not revoke invite');
    }
  }

  if (!activeProject) {
    return (
      <Screen title="Users">
        <Card>Select a project from the Projects page first.</Card>
      </Screen>
    );
  }

  if (loading) {
    return (
      <Screen title="Users">
        <Card>Loading users...</Card>
      </Screen>
    );
  }

  return (
    <Screen title="Users">
      <div className="grid gap-4 lg:grid-cols-[1.1fr_0.9fr]">
        <Card>
          <h2 className="text-base font-semibold text-[var(--text)]">Project Users</h2>
          <p className="mt-2 text-sm text-[var(--muted)]">
            Roles are project scoped. A user only gets the access assigned inside this project.
          </p>
          <div className="mt-4 space-y-3">
            {(state?.members ?? []).map((member) => (
              <div key={member.userId} className="rounded-md border border-[var(--border)] bg-[var(--surface)] p-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="text-sm font-medium text-[var(--text)]">{member.email || 'Unknown user'}</div>
                    <div className="mt-1 text-xs text-[var(--muted)]">
                      {activeRoleCopy.get(member.role)}
                      {member.isCurrentUser ? ' • You' : ''}
                    </div>
                  </div>
                  {canManageUsers ? (
                    <div className="flex gap-2">
                      <Select value={member.role} onChange={(e) => void handleRoleChange(member.userId, e.target.value as ProjectRole)}>
                        {roleOptions.map((role) => (
                          <option key={role.value} value={role.value}>
                            {role.label}
                          </option>
                        ))}
                      </Select>
                      <Button
                        variant="danger"
                        onClick={() => void handleRemoveMember(member.userId)}
                        disabled={member.isCurrentUser}
                        title={member.isCurrentUser ? 'Remove yourself from another admin account if needed.' : undefined}
                      >
                        Remove
                      </Button>
                    </div>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
        </Card>

        <div className="space-y-4">
          <Card>
            <h2 className="text-base font-semibold text-[var(--text)]">Invite Users</h2>
            <p className="mt-2 text-sm text-[var(--muted)]">
              Invite by email or create a reusable invite link. Links expire in 7 days.
            </p>
            {canManageUsers ? (
              <div className="mt-4 space-y-3">
                <Input
                  type="email"
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                  placeholder="name@example.com"
                />
                <Select value={inviteRole} onChange={(e) => setInviteRole(e.target.value as ProjectRole)}>
                  {roleOptions.map((role) => (
                    <option key={role.value} value={role.value}>
                      {role.label}
                    </option>
                  ))}
                </Select>
                <div className="flex flex-wrap gap-2">
                  <Button onClick={() => void handleInvite(true)} disabled={submitting}>
                    {submitting ? 'Creating...' : 'Invite by Email'}
                  </Button>
                  <Button variant="secondary" onClick={() => void handleInvite(false)} disabled={submitting}>
                    Create Invite Link
                  </Button>
                </div>
                {copiedLink ? (
                  <div className="rounded-md border border-[var(--border)] bg-[var(--surface)] p-3 text-xs text-[var(--muted)] break-all">
                    {copiedLink}
                  </div>
                ) : null}
              </div>
            ) : (
              <p className="mt-4 text-sm text-[var(--muted)]">Only project admins can invite users or change roles.</p>
            )}
          </Card>

          <Card>
            <h2 className="text-base font-semibold text-[var(--text)]">Pending Invites</h2>
            <div className="mt-4 space-y-3">
              {(state?.invites ?? []).length === 0 ? (
                <div className="text-sm text-[var(--muted)]">No invites yet.</div>
              ) : (
                (state?.invites ?? []).map((invite: ProjectInvite) => (
                  <div key={invite.id} className="rounded-md border border-[var(--border)] bg-[var(--surface)] p-3">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <div className="text-sm font-medium text-[var(--text)]">{invite.email || 'Invite link'}</div>
                        <div className="mt-1 text-xs text-[var(--muted)]">
                          {activeRoleCopy.get(invite.role)} • {invite.status}
                        </div>
                      </div>
                      <div className="flex gap-2">
                        <Button variant="secondary" onClick={() => void copyInviteLink(invite.inviteLink)}>
                          Copy link
                        </Button>
                        {canManageUsers ? (
                          <Button variant="danger" onClick={() => void handleRevokeInvite(invite.id)} disabled={invite.status !== 'pending'}>
                            Revoke
                          </Button>
                        ) : null}
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          </Card>
        </div>
      </div>
    </Screen>
  );
}
