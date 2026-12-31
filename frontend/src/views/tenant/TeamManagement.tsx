/**
 * Stratum AI - Team Management Page
 *
 * Manage team members and their access to the tenant.
 */

import { useState, useCallback, memo } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import {
  useTeamMembers,
  useInviteTeamMember,
  useUpdateTeamMember,
  useRemoveTeamMember,
  type TeamMember,
} from '@/api/team'
import { useToast } from '@/components/ui/use-toast'
import {
  UserPlusIcon,
  PencilIcon,
  TrashIcon,
  MagnifyingGlassIcon,
  ArrowLeftIcon,
  ShieldCheckIcon,
  EnvelopeIcon,
  CheckCircleIcon,
  XCircleIcon,
} from '@heroicons/react/24/outline'
import { cn } from '@/lib/utils'
import { dateLocale, tx } from '@/i18n/tx'

const ROLES = [
  { value: 'admin', label: 'Admin', description: 'Full access to all features' },
  { value: 'manager', label: 'Manager', description: 'Manage campaigns and team' },
  { value: 'analyst', label: 'Analyst', description: 'View reports and analytics' },
  { value: 'viewer', label: 'Viewer', description: 'Read-only access' },
]

const getRoleBadgeColor = (role: string) => {
  switch (role) {
    case 'admin':
      return 'bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-400'
    case 'manager':
      return 'bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-400'
    case 'analyst':
      return 'bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-400'
    default:
      return 'bg-gray-100 text-gray-800 dark:bg-gray-900/30 dark:text-gray-400'
  }
}

const formatDate = (dateString: string | null) => {
  if (!dateString) return tx('Never')
  return new Date(dateString).toLocaleDateString(dateLocale('en-US'), {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  })
}

interface UserRowProps {
  user: TeamMember
  onUpdateRole: (userId: number, role: string) => void
  onEdit: (user: TeamMember) => void
  onRemove: (userId: number, userName: string) => void
}

const UserRow = memo(function UserRow({ user, onUpdateRole, onEdit, onRemove }: UserRowProps) {
  return (
    <tr className="hover:bg-muted/50 transition-colors">
      <td className="px-6 py-4">
        <div className="flex items-center gap-3">
          <div className="h-7 w-7 flex-shrink-0 rounded-full bg-primary/10 flex items-center justify-center">
            <span className="text-sm font-medium text-primary">
              {user.full_name?.[0]?.toUpperCase() || user.email[0].toUpperCase()}
            </span>
          </div>
          <div>
            <p className="font-medium">{user.full_name || tx('No name')}</p>
            <p className="text-sm text-muted-foreground">
              {user.email}
              {user.department && (
                <span className="ms-2 px-2 py-0.5 rounded-full bg-muted text-xs font-medium">
                  {user.department}
                </span>
              )}
            </p>
          </div>
        </div>
      </td>
      <td className="px-6 py-4">
        <select
          value={user.role}
          onChange={(e) => onUpdateRole(user.id, e.target.value)}
          className={cn(
            'px-3 py-1 rounded-full text-xs font-medium border-0 cursor-pointer',
            getRoleBadgeColor(user.role)
          )}
        >
          {ROLES.map((role) => (
            <option key={role.value} value={role.value}>
              {tx(role.label)}
            </option>
          ))}
        </select>
      </td>
      <td className="px-6 py-4">
        <div className="flex items-center gap-2">
          {user.is_active ? (
            <>
              <CheckCircleIcon className="h-5 w-5 text-green-500" />
              <span className="text-sm text-green-600 dark:text-green-400">{tx('Active')}</span>
            </>
          ) : (
            <>
              <XCircleIcon className="h-5 w-5 text-red-500" />
              <span className="text-sm text-red-600 dark:text-red-400">{tx('Inactive')}</span>
            </>
          )}
        </div>
      </td>
      <td className="px-6 py-4 text-sm text-muted-foreground">
        {formatDate(user.last_login_at)}
      </td>
      <td className="px-6 py-4">
        <div className="flex items-center justify-end gap-2">
          <button
            onClick={() => onEdit(user)}
            className="p-2 rounded-lg hover:bg-accent transition-colors"
            title={tx('Edit member')}
            aria-label={tx('Edit member')}
          >
            <PencilIcon className="h-4 w-4" />
          </button>
          <button
            onClick={() => onRemove(user.id, user.full_name || user.email)}
            className="p-2 rounded-lg hover:bg-red-100 dark:hover:bg-red-900/30 text-red-600 transition-colors"
            title={tx('Remove member')}
            aria-label={tx('Remove member')}
          >
            <TrashIcon className="h-4 w-4" />
          </button>
        </div>
      </td>
    </tr>
  )
})

export default function TeamManagement() {
  const { tenantId } = useParams<{ tenantId: string }>()
  const navigate = useNavigate()
  const { toast } = useToast()

  const { data: usersData, isLoading, refetch } = useTeamMembers()
  const inviteMutation = useInviteTeamMember()
  const updateMutation = useUpdateTeamMember()
  const removeMutation = useRemoveTeamMember()

  const [searchQuery, setSearchQuery] = useState('')
  const [showInviteModal, setShowInviteModal] = useState(false)
  const [showEditModal, setShowEditModal] = useState(false)
  const [selectedUser, setSelectedUser] = useState<TeamMember | null>(null)
  const [newUser, setNewUser] = useState({
    email: '',
    full_name: '',
    role: 'viewer',
    department: '',
  })

  const users: TeamMember[] = usersData ?? []

  const filteredUsers = users.filter(
    (user) =>
      user.email.toLowerCase().includes(searchQuery.toLowerCase()) ||
      user.full_name?.toLowerCase().includes(searchQuery.toLowerCase())
  )

  const handleInvite = async () => {
    if (!newUser.email) {
      toast({
        title: tx('Error'),
        description: tx('Email is required'),
        variant: 'destructive',
      })
      return
    }

    try {
      await inviteMutation.mutateAsync({
        email: newUser.email,
        full_name: newUser.full_name || undefined,
        role: newUser.role,
        department: newUser.department || undefined,
      })
      toast({
        title: tx('Success'),
        description: tx('Team member invited successfully'),
      })
      setShowInviteModal(false)
      setNewUser({ email: '', full_name: '', role: 'viewer', department: '' })
      refetch()
    } catch (error) {
      toast({
        title: tx('Error'),
        description: error instanceof Error ? tx(error.message) : tx('Failed to invite team member'),
        variant: 'destructive',
      })
    }
  }

  const handleUpdateRole = useCallback(async (userId: number, newRole: string) => {
    try {
      await updateMutation.mutateAsync({
        userId,
        data: { role: newRole },
      })
      toast({
        title: tx('Success'),
        description: tx('Role updated successfully'),
      })
      refetch()
    } catch (error) {
      toast({
        title: tx('Error'),
        description: error instanceof Error ? tx(error.message) : tx('Failed to update role'),
        variant: 'destructive',
      })
    }
  }, [updateMutation, toast, refetch])

  const handleSaveEdit = useCallback(async (member: TeamMember) => {
    try {
      await updateMutation.mutateAsync({
        userId: member.id,
        data: {
          full_name: member.full_name ?? undefined,
          role: member.role,
          department: member.department,
        },
      })
      toast({
        title: tx('Success'),
        description: tx('Team member updated successfully'),
      })
      refetch()
    } catch (error) {
      toast({
        title: tx('Error'),
        description: error instanceof Error ? tx(error.message) : tx('Failed to update team member'),
        variant: 'destructive',
      })
    }
  }, [updateMutation, toast, refetch])

  const handleRemoveUser = useCallback(async (userId: number, userName: string) => {
    if (!confirm(tx('Are you sure you want to remove {{userName}} from the team?', { userName }))) {
      return
    }

    try {
      await removeMutation.mutateAsync(userId)
      toast({
        title: tx('Success'),
        description: tx('Team member removed successfully'),
      })
      refetch()
    } catch (error) {
      toast({
        title: tx('Error'),
        description: error instanceof Error ? tx(error.message) : tx('Failed to remove team member'),
        variant: 'destructive',
      })
    }
  }, [removeMutation, toast, refetch])

  const handleEditUser = useCallback((user: TeamMember) => {
    setSelectedUser(user)
    setShowEditModal(true)
  }, [])

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="animate-spin rounded-full h-6 w-6 border-b-2 border-primary" />
      </div>
    )
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <button
            onClick={() => navigate(`/app/${tenantId}/settings`)}
            className="p-2 rounded-lg hover:bg-accent transition-colors"
          >
            <ArrowLeftIcon className="rtl-flip h-5 w-5" />
          </button>
          <div>
            <h1 className="text-2xl font-bold">{tx('Team Management')}</h1>
            <p className="text-muted-foreground">
              {tx('Manage team members and their access permissions')}
            </p>
          </div>
        </div>
        <button
          onClick={() => setShowInviteModal(true)}
          className="flex items-center gap-2 px-4 py-2 rounded-lg bg-primary text-primary-foreground hover:opacity-90 transition-opacity"
        >
          <UserPlusIcon className="h-5 w-5" />
          {tx('Invite Member')}
        </button>
      </div>

      {/* Search */}
      <div className="relative">
        <MagnifyingGlassIcon className="absolute start-3 top-1/2 -translate-y-1/2 h-5 w-5 text-muted-foreground" />
        <input
          type="text"
          placeholder={tx('Search team members...')}
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          className="w-full ps-7 pe-4 py-2 rounded-lg border bg-background focus:outline-none focus:ring-2 focus:ring-primary/50"
        />
      </div>

      {/* Team Members Table */}
      <div className="rounded-xl border bg-card shadow-card overflow-hidden">
        <div className="overflow-x-auto">
        <table className="w-full">
          <thead className="bg-muted/50">
            <tr>
              <th className="text-start px-6 py-3 text-sm font-medium text-muted-foreground">
                {tx('Member')}
              </th>
              <th className="text-start px-6 py-3 text-sm font-medium text-muted-foreground">
                {tx('Role')}
              </th>
              <th className="text-start px-6 py-3 text-sm font-medium text-muted-foreground">
                {tx('Status')}
              </th>
              <th className="text-start px-6 py-3 text-sm font-medium text-muted-foreground">
                {tx('Last Login')}
              </th>
              <th className="text-end px-6 py-3 text-sm font-medium text-muted-foreground">
                {tx('Actions')}
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {filteredUsers.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-6 py-12 text-center text-muted-foreground">
                  {searchQuery ? tx('No team members found matching your search.') : tx('No team members yet. Invite your first team member!')}
                </td>
              </tr>
            ) : (
              filteredUsers.map((user) => (
                <UserRow
                  key={user.id}
                  user={user}
                  onUpdateRole={handleUpdateRole}
                  onEdit={handleEditUser}
                  onRemove={handleRemoveUser}
                />
              ))
            )}
          </tbody>
        </table>
        </div>
      </div>

      {/* Role Legend */}
      <div className="rounded-xl border bg-card p-6 shadow-card">
        <h3 className="font-semibold mb-4 flex items-center gap-2">
          <ShieldCheckIcon className="h-5 w-5" />
          {tx('Role Permissions')}
        </h3>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          {ROLES.map((role) => (
            <div key={role.value} className="p-4 rounded-lg bg-muted/50">
              <span className={cn('px-2 py-1 rounded-full text-xs font-medium', getRoleBadgeColor(role.value))}>
                {tx(role.label)}
              </span>
              <p className="text-sm text-muted-foreground mt-2">{tx(role.description)}</p>
            </div>
          ))}
        </div>
      </div>

      {/* Invite Modal */}
      {showInviteModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center">
          <div
            className="absolute inset-0 bg-black/50"
            onClick={() => setShowInviteModal(false)}
          />
          <div className="relative z-10 w-full max-w-md rounded-xl bg-card p-6 shadow-xl">
            <h2 className="text-lg font-semibold mb-4">{tx('Invite Team Member')}</h2>
            <div className="space-y-4">
              <div>
                <label className="block text-sm font-medium mb-2">{tx('Email Address')}</label>
                <div className="relative">
                  <EnvelopeIcon className="absolute start-3 top-1/2 -translate-y-1/2 h-5 w-5 text-muted-foreground" />
                  <input
                    type="email"
                    value={newUser.email}
                    onChange={(e) => setNewUser({ ...newUser, email: e.target.value })}
                    placeholder="email@example.com"
                    className="w-full ps-7 pe-4 py-2 rounded-lg border bg-background focus:outline-none focus:ring-2 focus:ring-primary/50"
                  />
                </div>
              </div>
              <div>
                <label className="block text-sm font-medium mb-2">{tx('Full Name')}</label>
                <input
                  type="text"
                  value={newUser.full_name}
                  onChange={(e) => setNewUser({ ...newUser, full_name: e.target.value })}
                  placeholder={tx('John Doe')}
                  className="w-full px-4 py-2 rounded-lg border bg-background focus:outline-none focus:ring-2 focus:ring-primary/50"
                />
              </div>
              <div>
                <label className="block text-sm font-medium mb-2">{tx('Role')}</label>
                <select
                  value={newUser.role}
                  onChange={(e) => setNewUser({ ...newUser, role: e.target.value })}
                  className="w-full px-4 py-2 rounded-lg border bg-background focus:outline-none focus:ring-2 focus:ring-primary/50"
                >
                  {ROLES.map((role) => (
                    <option key={role.value} value={role.value}>
                      {tx(role.label)} - {tx(role.description)}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium mb-2">{tx('Department')}</label>
                <input
                  type="text"
                  value={newUser.department}
                  onChange={(e) => setNewUser({ ...newUser, department: e.target.value })}
                  placeholder={tx('e.g. Media Buying')}
                  maxLength={100}
                  className="w-full px-4 py-2 rounded-lg border bg-background focus:outline-none focus:ring-2 focus:ring-primary/50"
                />
              </div>
            </div>
            <div className="flex justify-end gap-3 mt-6">
              <button
                onClick={() => setShowInviteModal(false)}
                className="px-4 py-2 rounded-lg border hover:bg-accent transition-colors"
              >
                {tx('Cancel')}
              </button>
              <button
                onClick={handleInvite}
                disabled={inviteMutation.isPending}
                className="px-4 py-2 rounded-lg bg-primary text-primary-foreground hover:opacity-90 transition-opacity disabled:opacity-50"
              >
                {inviteMutation.isPending ? tx('Inviting...') : tx('Send Invite')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Edit Modal */}
      {showEditModal && selectedUser && (
        <div className="fixed inset-0 z-50 flex items-center justify-center">
          <div
            className="absolute inset-0 bg-black/50"
            onClick={() => setShowEditModal(false)}
          />
          <div className="relative z-10 w-full max-w-md rounded-xl bg-card p-6 shadow-xl">
            <h2 className="text-lg font-semibold mb-4">{tx('Edit Team Member')}</h2>
            <div className="space-y-4">
              <div>
                <label className="block text-sm font-medium mb-2">{tx('Email Address')}</label>
                <input
                  type="email"
                  value={selectedUser.email}
                  disabled
                  className="w-full px-4 py-2 rounded-lg border bg-muted cursor-not-allowed"
                />
              </div>
              <div>
                <label className="block text-sm font-medium mb-2">{tx('Full Name')}</label>
                <input
                  type="text"
                  value={selectedUser.full_name || ''}
                  onChange={(e) =>
                    setSelectedUser({ ...selectedUser, full_name: e.target.value })
                  }
                  className="w-full px-4 py-2 rounded-lg border bg-background focus:outline-none focus:ring-2 focus:ring-primary/50"
                />
              </div>
              <div>
                <label className="block text-sm font-medium mb-2">{tx('Role')}</label>
                <select
                  value={selectedUser.role}
                  onChange={(e) =>
                    setSelectedUser({ ...selectedUser, role: e.target.value })
                  }
                  className="w-full px-4 py-2 rounded-lg border bg-background focus:outline-none focus:ring-2 focus:ring-primary/50"
                >
                  {ROLES.map((role) => (
                    <option key={role.value} value={role.value}>
                      {tx(role.label)} - {tx(role.description)}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium mb-2">{tx('Department')}</label>
                <input
                  type="text"
                  value={selectedUser.department || ''}
                  onChange={(e) =>
                    setSelectedUser({ ...selectedUser, department: e.target.value || null })
                  }
                  placeholder={tx('e.g. Media Buying')}
                  maxLength={100}
                  className="w-full px-4 py-2 rounded-lg border bg-background focus:outline-none focus:ring-2 focus:ring-primary/50"
                />
              </div>
            </div>
            <div className="flex justify-end gap-3 mt-6">
              <button
                onClick={() => setShowEditModal(false)}
                className="px-4 py-2 rounded-lg border hover:bg-accent transition-colors"
              >
                {tx('Cancel')}
              </button>
              <button
                onClick={async () => {
                  await handleSaveEdit(selectedUser)
                  setShowEditModal(false)
                }}
                disabled={updateMutation.isPending}
                className="px-4 py-2 rounded-lg bg-primary text-primary-foreground hover:opacity-90 transition-opacity disabled:opacity-50"
              >
                {updateMutation.isPending ? tx('Saving...') : tx('Save Changes')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
