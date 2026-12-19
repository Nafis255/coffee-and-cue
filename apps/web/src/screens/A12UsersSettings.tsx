import { useEffect, useState } from 'react';
import { Lock, Plus, Save, Users } from 'lucide-react';
import { api, type ApiUserRow, type AuthUser } from '../lib/api.js';

interface A12UsersSettingsProps {
  currentUser: AuthUser;
}

export function A12UsersSettings({ currentUser }: A12UsersSettingsProps) {
  const isOwner = currentUser.role === 'owner';
  const [userList, setUserList] = useState<ApiUserRow[]>([]);
  const [storeName, setStoreName] = useState('Coffee & Cue Makassar');
  const [newName, setNewName] = useState('');
  const [newRole, setNewRole] = useState<'cashier' | 'manager' | 'kitchen'>('cashier');
  const [newPin, setNewPin] = useState('556677');
  const [msg, setMsg] = useState<string | null>(null);

  const load = async () => {
    if (!isOwner) return;
    const [uRes, sRes] = await Promise.all([api.getUsers(), api.getSettings()]);
    setUserList(uRes.users);
    if (typeof sRes.settings.store_name === 'string') {
      setStoreName(sRes.settings.store_name);
    }
  };

  useEffect(() => {
    void load();
  }, [isOwner]);

  if (!isOwner) {
    return (
      <div className="admin-card p-10 text-center space-y-3 max-w-lg mx-auto">
        <Lock className="w-10 h-10 mx-auto text-[#a0673f]" />
        <h2 className="font-display text-2xl font-semibold text-[#2a1d15]">
          Khusus Pemilik (Owner)
        </h2>
        <p className="text-xs text-[#8a786b]">
          Pengelolaan akun pengguna, PIN kasir, dan pengaturan pajak/outlet dibatasi hanya untuk peran
          <strong> Owner</strong> sesuai kebijakan RBAC (TDD §6).
        </p>
      </div>
    );
  }

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    await api.createUser({ name: newName.trim(), role: newRole, pin: newPin });
    setNewName('');
    setMsg('Staf baru berhasil ditambahkan dan versi master diperbarui.');
    await load();
  };

  const handleToggleUser = async (u: ApiUserRow) => {
    if (u.id === currentUser.id) return;
    try {
      await api.updateUser(u.id, { active: !u.active });
      await load();
    } catch (err) {
      setMsg(err instanceof Error ? err.message : 'Gagal mengubah status pengguna');
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    await api.putSetting('store_name', storeName.trim());
    setMsg('Pengaturan outlet tersimpan.');
  };

  return (
    <div className="space-y-4">
      <section className="admin-hero p-5 sm:px-6">
        <div className="text-[11px] uppercase tracking-[0.14em] text-[#e3bd8f]/85 font-semibold">
          A12 · Pengguna, PIN &amp; Pengaturan Outlet
        </div>
        <h1 className="mt-1 text-[clamp(22px,2.2vw,28px)] font-medium text-[#fbf1e6]">
          Tim operasional &amp;{' '}
          <em className="font-display italic font-normal text-[#f0cfa6] text-[1.18em]">
            pengaturan
          </em>{' '}
          outlet
        </h1>
      </section>

      {msg && (
        <div className="rounded-2xl bg-[#163B28] text-[#F5ECE2] px-4 py-2.5 text-xs font-semibold">
          {msg}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-7 admin-card p-5 space-y-4">
          <div className="flex items-center gap-2">
            <Users className="w-4 h-4 text-[#a0673f]" />
            <h2 className="font-display text-2xl font-semibold text-[#2a1d15]">Daftar Pengguna</h2>
          </div>

          <form onSubmit={handleCreateUser} className="grid grid-cols-1 sm:grid-cols-4 gap-2">
            <input
              type="text"
              required
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Nama staf"
              className="rounded-xl bg-white border border-[#2a1d15]/15 px-3 py-2 text-xs outline-none"
            />
            <select
              value={newRole}
              onChange={(e) => setNewRole(e.target.value as 'cashier' | 'manager' | 'kitchen')}
              className="rounded-xl bg-white border border-[#2a1d15]/15 px-3 py-2 text-xs outline-none"
            >
              <option value="cashier">Kasir</option>
              <option value="manager">Manajer</option>
              <option value="kitchen">Dapur</option>
            </select>
            <input
              type="text"
              value={newPin}
              onChange={(e) => setNewPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
              placeholder="PIN 6 digit"
              className="rounded-xl bg-white border border-[#2a1d15]/15 px-3 py-2 text-xs font-mono outline-none"
            />
            <button
              type="submit"
              className="rounded-xl bg-[#3a2619] text-[#f0cfa6] px-3 py-2 text-xs font-semibold inline-flex items-center justify-center gap-1 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Tambah</span>
            </button>
          </form>

          <div className="divide-y divide-[#2a1d15]/8 text-xs">
            {userList.map((u) => (
              <div key={u.id} className="py-3 flex items-center justify-between gap-2">
                <div>
                  <div className="font-semibold text-[#2a1d15]">{u.name}</div>
                  <div className="text-[11px] text-[#8a786b] capitalize">{u.role}</div>
                </div>
                {u.id === currentUser.id ? (
                  <span className="rounded-full bg-[#3a2619] text-[#f0cfa6] px-3 py-1 text-[11px] font-semibold">
                    Anda (Aktif)
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => handleToggleUser(u)}
                    className={`rounded-full px-3 py-1 text-[11px] font-semibold cursor-pointer ${
                      u.active
                        ? 'bg-[#163B28]/14 text-[#163B28]'
                        : 'bg-rose-500/15 text-rose-700'
                    }`}
                  >
                    {u.active ? 'Aktif' : 'Nonaktif'}
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>

        <form onSubmit={handleSaveSettings} className="lg:col-span-5 admin-card p-5 space-y-4 h-fit">
          <h2 className="font-display text-2xl font-semibold text-[#2a1d15]">Identitas Outlet</h2>
          <div>
            <label className="block text-[11px] font-semibold uppercase text-[#8a786b] mb-1">
              Nama Outlet (Struk &amp; POS)
            </label>
            <input
              type="text"
              value={storeName}
              onChange={(e) => setStoreName(e.target.value)}
              className="w-full rounded-2xl bg-white border border-[#2a1d15]/15 px-4 py-2.5 text-xs font-semibold outline-none"
            />
          </div>
          <button
            type="submit"
            className="w-full min-h-[42px] rounded-full text-xs font-bold text-[#3b1a08] inline-flex items-center justify-center gap-1.5 cursor-pointer"
            style={{ background: 'linear-gradient(180deg, #e0a96d, #c9864a)' }}
          >
            <Save className="w-3.5 h-3.5" />
            <span>Simpan Pengaturan</span>
          </button>
        </form>
      </div>
    </div>
  );
}
