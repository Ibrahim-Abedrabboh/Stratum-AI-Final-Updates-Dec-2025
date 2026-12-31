/**
 * Superadmin Users Management
 * Manage all users across tenants with role assignment
 */

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CheckCircleIcon,
  EnvelopeIcon,
  MagnifyingGlassIcon,
  PencilIcon,
  PlusIcon,
  ShieldCheckIcon,
  TrashIcon,
  UserIcon,
  XCircleIcon,
} from '@heroicons/react/24/outline';
import { cn } from '@/lib/utils';
import { dateLocale, tx } from '@/i18n/tx';

 
const API_BASE = window.__RUNTIME_CONFIG__?.VITE_API_URL || import.meta.env.VITE_API_URL || '/api/v1';

// Helper to get auth headers
const getAuthHeaders = () => {
  const token = localStorage.getItem('access_token');
  return {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
};

interface User {
  id: number;
  tenant_id: number;
  email: string;
  full_name: string | null;
  role: string;
  is_active: boolean;
  is_verified: boolean;
  last_login_at: string | null;
  created_at: string;
  updated_at: string;
}

const roleColors: Record<string, string> = {
  superadmin: 'bg-purple-600 text-purple-100',
  admin: 'bg-blue-600 text-blue-100',
  manager: 'bg-green-600 text-green-100',
  analyst: 'bg-yellow-600 text-yellow-100',
  viewer: 'bg-neutral-600 text-neutral-100',
};

const roleLabels: Record<string, string> = {
  superadmin: 'Super Admin',
  admin: 'Admin',
  manager: 'Manager',
  analyst: 'Analyst',
  viewer: 'Viewer',
};

export default function SuperAdminUsers() {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<string>('');
  const [showInviteModal, setShowInviteModal] = useState(false);
  const [showEditModal, setShowEditModal] = useState(false);
  const [selectedUser, setSelectedUser] = useState<User | null>(null);

  // Form state
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState('analyst');
  const [inviteName, setInviteName] = useState('');
  const [editRole, setEditRole] = useState('');
  const [editActive, setEditActive] = useState(true);

  // Fetch users
  const { data: usersData, isLoading } = useQuery({
    queryKey: ['superadmin-users'],
    queryFn: async () => {
      const response = await fetch(`${API_BASE}/users`, {
        headers: getAuthHeaders(),
      });
      if (!response.ok) throw new Error('Failed to fetch users');
      return response.json();
    },
  });

  // Invite user mutation
  const inviteUser = useMutation({
    mutationFn: async (data: { email: string; role: string; full_name?: string }) => {
      const response = await fetch(`${API_BASE}/users/invite`, {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify(data),
      });
      if (!response.ok) throw new Error('Failed to invite user');
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['superadmin-users'] });
      setShowInviteModal(false);
      setInviteEmail('');
      setInviteRole('analyst');
      setInviteName('');
    },
  });

  // Update user mutation
  const updateUser = useMutation({
    mutationFn: async ({
      userId,
      data,
    }: {
      userId: number;
      data: { role?: string; is_active?: boolean };
    }) => {
      const response = await fetch(`${API_BASE}/users/${userId}`, {
        method: 'PATCH',
        headers: getAuthHeaders(),
        body: JSON.stringify(data),
      });
      if (!response.ok) throw new Error('Failed to update user');
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['superadmin-users'] });
      setShowEditModal(false);
      setSelectedUser(null);
    },
  });

  // Delete user mutation
  const deleteUser = useMutation({
    mutationFn: async (userId: number) => {
      const response = await fetch(`${API_BASE}/users/${userId}`, {
        method: 'DELETE',
        headers: getAuthHeaders(),
      });
      if (!response.ok) throw new Error('Failed to delete user');
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['superadmin-users'] });
    },
  });

  const users: User[] = usersData?.data || [];

  // Filter users
  const filteredUsers = users.filter((user) => {
    const matchesSearch =
      !search ||
      user.email.toLowerCase().includes(search.toLowerCase()) ||
      user.full_name?.toLowerCase().includes(search.toLowerCase());
    const matchesRole = !roleFilter || user.role === roleFilter;
    return matchesSearch && matchesRole;
  });

  const handleInvite = () => {
    if (!inviteEmail) return;
    inviteUser.mutate({
      email: inviteEmail,
      role: inviteRole,
      full_name: inviteName || undefined,
    });
  };

  const handleEdit = (user: User) => {
    setSelectedUser(user);
    setEditRole(user.role);
    setEditActive(user.is_active);
    setShowEditModal(true);
  };

  const handleSaveEdit = () => {
    if (!selectedUser) return;
    updateUser.mutate({
      userId: selectedUser.id,
      data: {
        role: editRole,
        is_active: editActive,
      },
    });
  };

  const handleDelete = (user: User) => {
    if (confirm(tx('Are you sure you want to delete {{email}}?', { email: user.email }))) {
      deleteUser.mutate(user.id);
    }
  };

  return (
    <div className="p-6 space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-white flex items-center gap-3">
            <UserIcon className="w-7 h-7 text-purple-400" />
            {tx('User Management')}
          </h1>
          <p className="text-neutral-400 mt-1">{tx('Manage users and their permissions')}</p>
        </div>
        <button
          onClick={() => setShowInviteModal(true)}
          className="flex items-center gap-2 px-4 py-2 bg-purple-600 hover:bg-purple-700 text-white rounded-lg transition-colors"
        >
          <PlusIcon className="w-5 h-5" />
          {tx('Invite User')}
        </button>
      </div>

      {/* Filters */}
      <div className="flex items-center gap-4">
        <div className="relative flex-1 max-w-md">
          <MagnifyingGlassIcon className="absolute start-3 top-1/2 -translate-y-1/2 w-5 h-5 text-neutral-500" />
          <input
            type="text"
            placeholder={tx('Search by email or name...')}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full ps-7 pe-4 py-2 bg-neutral-800 border border-neutral-700 rounded-lg text-white placeholder-neutral-500 focus:outline-none focus:border-purple-500"
          />
        </div>
        <select
          value={roleFilter}
          onChange={(e) => setRoleFilter(e.target.value)}
          className="px-4 py-2 bg-neutral-800 border border-neutral-700 rounded-lg text-white focus:outline-none focus:border-purple-500"
        >
          <option value="">{tx('All Roles')}</option>
          <option value="superadmin">{tx('Super Admin')}</option>
          <option value="admin">{tx('Admin')}</option>
          <option value="manager">{tx('Manager')}</option>
          <option value="analyst">{tx('Analyst')}</option>
          <option value="viewer">{tx('Viewer')}</option>
        </select>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <div className="bg-neutral-900 border border-neutral-800 rounded-xl p-4">
          <div className="text-2xl font-bold text-white">{users.length}</div>
          <div className="text-sm text-neutral-400">{tx('Total Users')}</div>
        </div>
        <div className="bg-neutral-900 border border-neutral-800 rounded-xl p-4">
          <div className="text-2xl font-bold text-green-400">
            {users.filter((u) => u.is_active).length}
          </div>
          <div className="text-sm text-neutral-400">{tx('Active')}</div>
        </div>
        <div className="bg-neutral-900 border border-neutral-800 rounded-xl p-4">
          <div className="text-2xl font-bold text-purple-400">
            {users.filter((u) => u.role === 'superadmin' || u.role === 'admin').length}
          </div>
          <div className="text-sm text-neutral-400">{tx('Admins')}</div>
        </div>
        <div className="bg-neutral-900 border border-neutral-800 rounded-xl p-4">
          <div className="text-2xl font-bold text-blue-400">
            {users.filter((u) => u.is_verified).length}
          </div>
          <div className="text-sm text-neutral-400">{tx('Verified')}</div>
        </div>
      </div>

      {/* Users Table */}
      <div className="bg-neutral-900 border border-neutral-800 rounded-xl overflow-x-auto">
        <table className="w-full">
          <thead className="bg-neutral-800/50">
            <tr>
              <th className="text-start px-6 py-3 text-xs font-medium text-neutral-400 uppercase tracking-wider">
                {tx('User')}
              </th>
              <th className="text-start px-6 py-3 text-xs font-medium text-neutral-400 uppercase tracking-wider">
                {tx('Role')}
              </th>
              <th className="text-start px-6 py-3 text-xs font-medium text-neutral-400 uppercase tracking-wider">
                {tx('Status')}
              </th>
              <th className="text-start px-6 py-3 text-xs font-medium text-neutral-400 uppercase tracking-wider">
                {tx('Last Login')}
              </th>
              <th className="text-start px-6 py-3 text-xs font-medium text-neutral-400 uppercase tracking-wider">
                {tx('Created')}
              </th>
              <th className="text-end px-6 py-3 text-xs font-medium text-neutral-400 uppercase tracking-wider">
                {tx('Actions')}
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-neutral-800">
            {isLoading ? (
              <tr>
                <td colSpan={6} className="px-6 py-12 text-center text-neutral-500">
                  {tx('Loading users...')}
                </td>
              </tr>
            ) : filteredUsers.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-6 py-12 text-center text-neutral-500">
                  {tx('No users found')}
                </td>
              </tr>
            ) : (
              filteredUsers.map((user) => (
                <tr key={user.id} className="hover:bg-neutral-800/30 transition-colors">
                  <td className="px-6 py-4">
                    <div className="flex items-center gap-3">
                      <div className="w-7 h-7 flex-shrink-0 rounded-full bg-neutral-700 flex items-center justify-center">
                        <UserIcon className="w-5 h-5 text-neutral-400" />
                      </div>
                      <div>
                        <div className="text-white font-medium">{user.full_name || tx('No name')}</div>
                        <div className="text-sm text-neutral-400">{user.email}</div>
                      </div>
                    </div>
                  </td>
                  <td className="px-6 py-4">
                    <span
                      className={cn(
                        'px-2 py-1 rounded-full text-xs font-medium',
                        roleColors[user.role] || 'bg-neutral-600'
                      )}
                    >
                      {user.role === 'superadmin' && (
                        <ShieldCheckIcon className="w-3 h-3 inline me-1" />
                      )}
                      {tx(roleLabels[user.role]) || user.role}
                    </span>
                  </td>
                  <td className="px-6 py-4">
                    <div className="flex items-center gap-2">
                      {user.is_active ? (
                        <span className="flex items-center gap-1 text-green-400 text-sm">
                          <CheckCircleIcon className="w-4 h-4" />
                          {tx('Active')}
                        </span>
                      ) : (
                        <span className="flex items-center gap-1 text-red-400 text-sm">
                          <XCircleIcon className="w-4 h-4" />
                          {tx('Inactive')}
                        </span>
                      )}
                      {user.is_verified && (
                        <span className="text-blue-400 text-xs">{tx('(Verified)')}</span>
                      )}
                    </div>
                  </td>
                  <td className="px-6 py-4 text-sm text-neutral-400">
                    {user.last_login_at
                      ? new Date(user.last_login_at).toLocaleDateString(dateLocale())
                      : tx('Never')}
                  </td>
                  <td className="px-6 py-4 text-sm text-neutral-400">
                    {new Date(user.created_at).toLocaleDateString(dateLocale())}
                  </td>
                  <td className="px-6 py-4">
                    <div className="flex items-center justify-end gap-2">
                      <button
                        onClick={() => handleEdit(user)}
                        className="p-2 text-neutral-400 hover:text-white hover:bg-neutral-700 rounded-lg transition-colors"
                        title={tx('Edit user')}
                      >
                        <PencilIcon className="w-4 h-4" />
                      </button>
                      <button
                        onClick={() => handleDelete(user)}
                        className="p-2 text-neutral-400 hover:text-red-400 hover:bg-red-500/10 rounded-lg transition-colors"
                        title={tx('Delete user')}
                      >
                        <TrashIcon className="w-4 h-4" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Invite Modal */}
      {showInviteModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
          <div className="bg-neutral-900 border border-neutral-800 rounded-xl p-6 w-full max-w-md">
            <h3 className="text-lg font-semibold text-white mb-4 flex items-center gap-2">
              <EnvelopeIcon className="w-5 h-5 text-purple-400" />
              {tx('Invite New User')}
            </h3>
            <div className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-neutral-300 mb-1">{tx('Email *')}</label>
                <input
                  type="email"
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                  placeholder="user@example.com"
                  className="w-full px-4 py-2 bg-neutral-800 border border-neutral-700 rounded-lg text-white placeholder-neutral-500 focus:outline-none focus:border-purple-500"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-neutral-300 mb-1">{tx('Full Name')}</label>
                <input
                  type="text"
                  value={inviteName}
                  onChange={(e) => setInviteName(e.target.value)}
                  placeholder={tx('John Doe')}
                  className="w-full px-4 py-2 bg-neutral-800 border border-neutral-700 rounded-lg text-white placeholder-neutral-500 focus:outline-none focus:border-purple-500"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-neutral-300 mb-1">{tx('Role *')}</label>
                <select
                  value={inviteRole}
                  onChange={(e) => setInviteRole(e.target.value)}
                  className="w-full px-4 py-2 bg-neutral-800 border border-neutral-700 rounded-lg text-white focus:outline-none focus:border-purple-500"
                >
                  <option value="viewer">{tx('Viewer')}</option>
                  <option value="analyst">{tx('Analyst')}</option>
                  <option value="manager">{tx('Manager')}</option>
                  <option value="admin">{tx('Admin')}</option>
                  <option value="superadmin">{tx('Super Admin')}</option>
                </select>
              </div>
            </div>
            <div className="flex justify-end gap-3 mt-6">
              <button
                onClick={() => {
                  setShowInviteModal(false);
                  setInviteEmail('');
                  setInviteName('');
                }}
                className="px-4 py-2 text-neutral-400 hover:text-white transition-colors"
              >
                {tx('Cancel')}
              </button>
              <button
                onClick={handleInvite}
                disabled={!inviteEmail || inviteUser.isPending}
                className="px-4 py-2 bg-purple-600 hover:bg-purple-700 text-white rounded-lg disabled:opacity-50 transition-colors"
              >
                {inviteUser.isPending ? tx('Inviting...') : tx('Send Invite')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Edit Modal */}
      {showEditModal && selectedUser && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
          <div className="bg-neutral-900 border border-neutral-800 rounded-xl p-6 w-full max-w-md">
            <h3 className="text-lg font-semibold text-white mb-4">{tx('Edit User')}</h3>
            <p className="text-neutral-400 text-sm mb-4">{selectedUser.email}</p>
            <div className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-neutral-300 mb-1">{tx('Role')}</label>
                <select
                  value={editRole}
                  onChange={(e) => setEditRole(e.target.value)}
                  className="w-full px-4 py-2 bg-neutral-800 border border-neutral-700 rounded-lg text-white focus:outline-none focus:border-purple-500"
                >
                  <option value="viewer">{tx('Viewer')}</option>
                  <option value="analyst">{tx('Analyst')}</option>
                  <option value="manager">{tx('Manager')}</option>
                  <option value="admin">{tx('Admin')}</option>
                  <option value="superadmin">{tx('Super Admin')}</option>
                </select>
              </div>
              <div className="flex items-center gap-3">
                <input
                  type="checkbox"
                  id="editActive"
                  checked={editActive}
                  onChange={(e) => setEditActive(e.target.checked)}
                  className="w-4 h-4 rounded border-neutral-600 text-purple-600 focus:ring-purple-500"
                />
                <label htmlFor="editActive" className="text-sm text-neutral-300">
                  {tx('Active')}
                </label>
              </div>
            </div>
            <div className="flex justify-end gap-3 mt-6">
              <button
                onClick={() => {
                  setShowEditModal(false);
                  setSelectedUser(null);
                }}
                className="px-4 py-2 text-neutral-400 hover:text-white transition-colors"
              >
                {tx('Cancel')}
              </button>
              <button
                onClick={handleSaveEdit}
                disabled={updateUser.isPending}
                className="px-4 py-2 bg-purple-600 hover:bg-purple-700 text-white rounded-lg disabled:opacity-50 transition-colors"
              >
                {updateUser.isPending ? tx('Saving...') : tx('Save Changes')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
