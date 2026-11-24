import type {
  Library,
  RoleName,
  UpdateUserLibraryAccessRequest,
  UserLibraryAccessMode,
} from '@sonora/core';
import { type FormEvent, useMemo, useState } from 'react';
import type { AdminInvitationDto, PublicUserDto } from '../../client.js';
import { CopyIcon, EyeIcon, EyeOffIcon } from '../../components/StudioIcons.js';
import {
  Button,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  IconButton,
  Input,
  Skeleton,
  useToast,
} from '../../design-system/components.js';
import { evaluatePasswordStrength } from '../../utils/passwordStrength.js';
import { copyTextToClipboard } from '../../utils/clipboard.js';
import { translateInviteStatus, translateUserRole } from '../../utils/i18n.js';

export interface UsersAndInvitesSectionProps {
  users: PublicUserDto[];
  libraries: Library[];
  invitations: AdminInvitationDto[];
  isLoadingUsers: boolean;
  isErrorUsers: boolean;
  usersErrorMessage?: string | undefined;
  onRetryUsers: () => void;
  generatedInvite: {
    token: string;
    roleName: RoleName;
    expiresAt: string;
  } | null;
  onCreateUser: (input: {
    username: string;
    password: string;
    roleName: RoleName;
  }) => Promise<void>;
  onToggleUserActive: (
    userId: string,
    username: string,
    nextActive: boolean,
  ) => Promise<void>;
  onUpdateUserLibraries: (
    userId: string,
    username: string,
    body: UpdateUserLibraryAccessRequest,
  ) => Promise<void>;
  onCreateInvite: (roleName: RoleName) => Promise<void>;
}

export function UsersAndInvitesSection({
  users,
  libraries,
  invitations,
  isLoadingUsers,
  isErrorUsers,
  usersErrorMessage,
  onRetryUsers,
  generatedInvite,
  onCreateUser,
  onToggleUserActive,
  onUpdateUserLibraries,
  onCreateInvite,
}: UsersAndInvitesSectionProps) {
  const { pushToast } = useToast();
  const [newUsername, setNewUsername] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [newRole, setNewRole] = useState<RoleName>('user');
  const [userFormError, setUserFormError] = useState<string | null>(null);
  const [inviteRole, setInviteRole] = useState<RoleName>('user');
  const [lockConfirmUser, setLockConfirmUser] = useState<PublicUserDto | null>(
    null,
  );
  const [isUpdatingUser, setIsUpdatingUser] = useState(false);
  const [editingUserId, setEditingUserId] = useState<string | null>(null);
  const [draftMode, setDraftMode] = useState<UserLibraryAccessMode>('all');
  const [draftLibraryIds, setDraftLibraryIds] = useState<string[]>([]);
  const [isSavingLibraries, setIsSavingLibraries] = useState(false);

  const newUserPasswordStrength = useMemo(
    () => evaluatePasswordStrength(newPassword),
    [newPassword],
  );

  async function handleSubmitUser(e: FormEvent) {
    e.preventDefault();
    setUserFormError(null);
    if (newUsername.trim().length < 3 || newPassword.length < 8) {
      const msg =
        'Benutzername (mindestens 3 Zeichen) und Passwort (mindestens 8 Zeichen) sind erforderlich.';
      setUserFormError(msg);
      pushToast(msg, 'danger');
      return;
    }
    try {
      await onCreateUser({
        username: newUsername.trim(),
        password: newPassword,
        roleName: newRole,
      });
      setNewUsername('');
      setNewPassword('');
      setShowNewPassword(false);
    } catch (err) {
      setUserFormError(
        err instanceof Error
          ? err.message
          : 'Benutzer konnte nicht erstellt werden',
      );
    }
  }

  async function handleConfirmToggleUser() {
    if (!lockConfirmUser) return;
    setIsUpdatingUser(true);
    try {
      await onToggleUserActive(
        lockConfirmUser.id,
        lockConfirmUser.username,
        !lockConfirmUser.isActive,
      );
      setLockConfirmUser(null);
    } finally {
      setIsUpdatingUser(false);
    }
  }

  function handleOpenLibraryEditor(user: PublicUserDto) {
    if (editingUserId === user.id) {
      setEditingUserId(null);
      return;
    }
    setEditingUserId(user.id);
    setDraftMode(
      user.libraryAccessMode === 'restricted' ? 'restricted' : 'all',
    );
    setDraftLibraryIds(user.allowedLibraryIds ?? []);
  }

  async function handleSaveUserLibraries(user: PublicUserDto) {
    setIsSavingLibraries(true);
    try {
      await onUpdateUserLibraries(user.id, user.username, {
        mode: draftMode,
        libraryIds: draftMode === 'restricted' ? draftLibraryIds : [],
      });
      setEditingUserId(null);
    } finally {
      setIsSavingLibraries(false);
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <div className="space-y-6">
        <form
          onSubmit={handleSubmitUser}
          className="sn-surface space-y-4 p-5"
          noValidate
        >
          <h3 className="text-base font-bold sn-text-primary">
            Benutzerkonto erstellen
          </h3>
          <Input
            label="Benutzername"
            placeholder="mitglied"
            value={newUsername}
            onChange={(e) => {
              setNewUsername(e.target.value);
            }}
          />
          <div className="space-y-1">
            <Input
              label="Initial-Passwort"
              type={showNewPassword ? 'text' : 'password'}
              placeholder="Mindestens 8 Zeichen"
              value={newPassword}
              onChange={(e) => {
                setNewPassword(e.target.value);
              }}
              rightSlot={
                <IconButton
                  label={
                    showNewPassword ? 'Passwort verbergen' : 'Passwort anzeigen'
                  }
                  onClick={() => {
                    setShowNewPassword((prev) => !prev);
                  }}
                >
                  {showNewPassword ? (
                    <EyeOffIcon className="w-4 h-4" />
                  ) : (
                    <EyeIcon className="w-4 h-4" />
                  )}
                </IconButton>
              }
            />
            {newPassword.length > 0 ? (
              <p className="sn-text-secondary text-xs">
                Passwortstärke:{' '}
                <span className="font-semibold">
                  {newUserPasswordStrength.label}
                </span>
              </p>
            ) : null}
          </div>

          <div className="flex items-center gap-2">
            <Button
              variant={newRole === 'user' ? 'primary' : 'secondary'}
              onClick={() => {
                setNewRole('user');
              }}
            >
              Rolle: Mitglied
            </Button>
            <Button
              variant={newRole === 'admin' ? 'primary' : 'secondary'}
              onClick={() => {
                setNewRole('admin');
              }}
            >
              Rolle: Administrator
            </Button>
          </div>

          {userFormError ? (
            <p
              role="alert"
              className="sn-text-danger rounded-md border border-[var(--sn-danger)] px-3 py-2 text-xs font-medium"
            >
              {userFormError}
            </p>
          ) : null}

          <Button type="submit" variant="primary">
            Benutzer anlegen
          </Button>
        </form>

        <section className="sn-surface space-y-4 p-5">
          <h3 className="text-base font-bold sn-text-primary">
            Einmal-Einladungscodes ({String(invitations.length)})
          </h3>
          <p className="sn-text-secondary text-xs">
            Erstelle einen 72 Stunden gültigen Einmal-Code, den Freunde oder
            Mitglieder auf dem Anmeldebildschirm einlösen können.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant={inviteRole === 'user' ? 'primary' : 'secondary'}
              onClick={() => {
                setInviteRole('user');
              }}
            >
              Als Mitglied einladen
            </Button>
            <Button
              variant={inviteRole === 'admin' ? 'primary' : 'secondary'}
              onClick={() => {
                setInviteRole('admin');
              }}
            >
              Als Administrator einladen
            </Button>
            <Button
              variant="primary"
              onClick={() => {
                void onCreateInvite(inviteRole);
              }}
            >
              Einladungscode erzeugen
            </Button>
          </div>

          {generatedInvite ? (
            <div className="sn-surface-tinted space-y-2 p-4">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold sn-text-primary">
                  Einmal-Einladungscode (
                  {translateUserRole(generatedInvite.roleName)}):
                </p>
                <Button
                  variant="secondary"
                  onClick={() => {
                    void copyTextToClipboard(generatedInvite.token).then(
                      (ok) => {
                        pushToast(
                          ok
                            ? 'Einladungscode kopiert'
                            : 'Kopieren fehlgeschlagen',
                          ok ? 'success' : 'danger',
                        );
                      },
                    );
                  }}
                >
                  <CopyIcon className="w-3.5 h-3.5 mr-1.5" />
                  Code kopieren
                </Button>
              </div>
              <code className="sn-tabular block break-all rounded bg-[var(--sn-bg-canvas)] p-2 text-xs font-semibold">
                {generatedInvite.token}
              </code>
            </div>
          ) : null}

          {invitations.length > 0 ? (
            <ul className="divide-y divide-[var(--sn-border-subtle)] rounded-xl border border-[var(--sn-border-subtle)] text-xs">
              {invitations.slice(0, 8).map((inv) => (
                <li
                  key={inv.id}
                  className="flex items-center justify-between gap-2 px-3 py-2"
                >
                  <div>
                    <span className="font-semibold sn-text-primary">
                      {translateUserRole(inv.roleName)}
                    </span>
                    <span className="sn-text-secondary ml-2">
                      Läuft ab:{' '}
                      {new Date(inv.expiresAt).toLocaleDateString('de-DE')}
                    </span>
                  </div>
                  <span className="sn-tabular font-semibold sn-text-muted">
                    {translateInviteStatus(inv.status)}
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
        </section>
      </div>

      <section className="sn-surface space-y-4 p-5">
        <h3 className="text-base font-bold sn-text-primary">
          Registrierte Benutzer ({String(users.length)})
        </h3>

        {isLoadingUsers ? (
          <Skeleton variant="row" count={3} />
        ) : isErrorUsers ? (
          <ErrorState
            title="Benutzerliste konnte nicht geladen werden"
            message={usersErrorMessage}
            onRetry={onRetryUsers}
          />
        ) : users.length === 0 ? (
          <EmptyState
            title="Keine Benutzer gefunden"
            description="Erstelle links das erste Mitglieds- oder Administratorkonto."
          />
        ) : (
          <ul className="divide-y divide-[var(--sn-border-subtle)] rounded-xl border border-[var(--sn-border-subtle)]">
            {users.map((u) => {
              const isRestricted =
                u.roleName !== 'admin' && u.libraryAccessMode === 'restricted';
              const assignedCount = u.allowedLibraryIds?.length ?? 0;
              const accessBadgeLabel = isRestricted
                ? assignedCount === 0
                  ? 'Keine Mediathek'
                  : assignedCount === 1
                    ? '1 Mediathek'
                    : `${String(assignedCount)} Mediatheken`
                : 'Alle Mediatheken';
              const isEditing =
                editingUserId === u.id && u.roleName !== 'admin';

              return (
                <li key={u.id} className="space-y-3 px-4 py-3">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <p className="text-sm font-semibold sn-text-primary">
                        {u.username}{' '}
                        {!u.isActive ? (
                          <span className="sn-text-danger text-xs uppercase">
                            (Gesperrt)
                          </span>
                        ) : null}
                      </p>
                      <p className="sn-text-secondary text-xs">
                        Erstellt am{' '}
                        {new Date(u.createdAt).toLocaleDateString('de-DE')}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="sn-tabular rounded border border-[var(--sn-border-strong)] px-2.5 py-1 text-xs font-semibold">
                        {translateUserRole(u.roleName)}
                      </span>
                      <span
                        className={`sn-tabular rounded px-2.5 py-1 text-xs font-semibold ${
                          isRestricted && assignedCount === 0
                            ? 'border border-[var(--sn-danger)] sn-text-danger'
                            : 'sn-surface-tinted sn-text-secondary'
                        }`}
                      >
                        {accessBadgeLabel}
                      </span>
                      {u.roleName !== 'admin' ? (
                        <Button
                          variant={isEditing ? 'primary' : 'secondary'}
                          onClick={() => {
                            handleOpenLibraryEditor(u);
                          }}
                        >
                          Mediatheken
                        </Button>
                      ) : null}
                      <Button
                        variant={u.isActive ? 'ghost' : 'secondary'}
                        onClick={() => {
                          if (u.isActive) {
                            setLockConfirmUser(u);
                          } else {
                            void onToggleUserActive(u.id, u.username, true);
                          }
                        }}
                      >
                        {u.isActive ? 'Sperren' : 'Aktivieren'}
                      </Button>
                    </div>
                  </div>

                  {isEditing ? (
                    <div className="sn-surface-tinted space-y-3 rounded-xl p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-xs font-semibold sn-text-primary">
                          Mediathek-Zugriff für „{u.username}“
                        </p>
                        <div className="flex flex-wrap items-center gap-2">
                          <Button
                            variant={
                              draftMode === 'all' ? 'primary' : 'secondary'
                            }
                            disabled={isSavingLibraries}
                            onClick={() => {
                              setDraftMode('all');
                            }}
                          >
                            Alle Mediatheken
                          </Button>
                          <Button
                            variant={
                              draftMode === 'restricted'
                                ? 'primary'
                                : 'secondary'
                            }
                            disabled={isSavingLibraries}
                            onClick={() => {
                              setDraftMode('restricted');
                            }}
                          >
                            Eingeschränkte Auswahl
                          </Button>
                        </div>
                      </div>

                      {draftMode === 'restricted' ? (
                        libraries.length === 0 ? (
                          <p className="sn-text-secondary text-xs">
                            Noch keine Mediatheken angelegt. Lege zuerst eine
                            Mediathek unter „Mediatheken“ an.
                          </p>
                        ) : (
                          <div className="grid gap-2 sm:grid-cols-2">
                            {libraries.map((lib) => {
                              const checked = draftLibraryIds.includes(lib.id);
                              return (
                                <label
                                  key={lib.id}
                                  className="sn-surface-interactive flex cursor-pointer items-center gap-2.5 px-3 py-2 text-xs"
                                >
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    disabled={isSavingLibraries}
                                    onChange={(e) => {
                                      const nextChecked = e.target.checked;
                                      setDraftLibraryIds((prev) =>
                                        nextChecked
                                          ? Array.from(
                                              new Set([...prev, lib.id]),
                                            )
                                          : prev.filter((id) => id !== lib.id),
                                      );
                                    }}
                                    className="h-4 w-4 accent-[var(--sn-accent)]"
                                  />
                                  <span className="font-medium sn-text-primary">
                                    {lib.name}
                                    {!lib.isEnabled ? (
                                      <span className="sn-text-muted ml-1">
                                        (deaktiviert)
                                      </span>
                                    ) : null}
                                  </span>
                                </label>
                              );
                            })}
                          </div>
                        )
                      ) : null}

                      <div className="flex flex-wrap items-center justify-end gap-2">
                        <Button
                          variant="ghost"
                          disabled={isSavingLibraries}
                          onClick={() => {
                            setEditingUserId(null);
                          }}
                        >
                          Abbrechen
                        </Button>
                        <Button
                          variant="primary"
                          disabled={isSavingLibraries}
                          onClick={() => {
                            void handleSaveUserLibraries(u);
                          }}
                        >
                          {isSavingLibraries ? 'Speichere…' : 'Speichern'}
                        </Button>
                      </div>
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <ConfirmDialog
        open={lockConfirmUser !== null}
        title="Benutzerkonto sperren?"
        description={
          lockConfirmUser
            ? `Der Zugang für „${lockConfirmUser.username}“ wird sofort deaktiviert und aktive Sitzungen werden blockiert.`
            : ''
        }
        confirmLabel="Benutzer sperren"
        busy={isUpdatingUser}
        onCancel={() => {
          setLockConfirmUser(null);
        }}
        onConfirm={() => {
          void handleConfirmToggleUser();
        }}
      />
    </div>
  );
}
