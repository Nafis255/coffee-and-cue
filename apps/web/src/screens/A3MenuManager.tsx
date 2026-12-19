import { useEffect, useMemo, useRef, useState } from 'react';
import { ChefHat, Plus, RotateCcw, Search, Trash2 } from 'lucide-react';
import { api, formatRp, type ApiMenuItem } from '../lib/api.js';

interface A3MenuManagerProps {
  menus: ApiMenuItem[];
  onRefresh: () => Promise<void>;
  onOpenRecipe: (menuId: string) => void;
}

const CATEGORIES = ['Kopi Signature', 'Non-Kopi', 'Makanan', 'Cemilan'];

export function A3MenuManager({ menus, onRefresh, onOpenRecipe }: A3MenuManagerProps) {
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('Semua');
  const [showAdd, setShowAdd] = useState(false);
  const [name, setName] = useState('');
  const [category, setCategory] = useState<string>('Kopi Signature');
  const [priceText, setPriceText] = useState('32000');
  const [saving, setSaving] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [undoMenu, setUndoMenu] = useState<{ id: string; name: string } | null>(null);
  const undoTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (undoTimerRef.current !== null) window.clearTimeout(undoTimerRef.current);
    };
  }, []);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return menus.filter((m) => {
      if (categoryFilter !== 'Semua' && m.category !== categoryFilter) return false;
      if (q) return m.name.toLowerCase().includes(q) || m.category.toLowerCase().includes(q);
      return true;
    });
  }, [menus, search, categoryFilter]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const price = Number.parseInt(priceText.replace(/\D/g, '') || '0', 10);
    if (!name.trim() || price <= 0) return;
    setSaving(true);
    try {
      await api.createMenuItem({ name: name.trim(), category, price, taxCategory: 'fnb', active: true });
      setName('');
      setShowAdd(false);
      await onRefresh();
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (item: ApiMenuItem) => {
    await api.updateMenuItem(item.id, { active: !item.active });
    await onRefresh();
  };

  const handleDelete = async (item: ApiMenuItem) => {
    if (confirmDeleteId !== item.id) {
      setConfirmDeleteId(item.id);
      window.setTimeout(() => {
        setConfirmDeleteId((curr) => (curr === item.id ? null : curr));
      }, 4000);
      return;
    }
    setConfirmDeleteId(null);
    await api.deleteMenuItem(item.id);
    setUndoMenu({ id: item.id, name: item.name });
    if (undoTimerRef.current !== null) window.clearTimeout(undoTimerRef.current);
    undoTimerRef.current = window.setTimeout(() => setUndoMenu(null), 5000);
    await onRefresh();
  };

  const handleRestoreMenu = async () => {
    if (!undoMenu) return;
    const target = undoMenu;
    setUndoMenu(null);
    if (undoTimerRef.current !== null) window.clearTimeout(undoTimerRef.current);
    await api.restoreMenuItem(target.id);
    await onRefresh();
  };

  return (
    <div className="space-y-4">
      <section className="admin-hero relative overflow-hidden p-5 sm:px-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="text-[11px] uppercase tracking-[0.14em] text-[#e3bd8f]/85 font-semibold">
            A3 · Katalog Menu &amp; Sinkronisasi Master
          </div>
          <h1 className="text-[clamp(22px,2.2vw,28px)] font-medium text-[#fbf1e6]">
            Kelola daftar{' '}
            <em className="font-display italic font-normal text-[#f0cfa6] text-[1.18em]">menu</em>{' '}
            &amp; harga jual
          </h1>
          <p className="text-xs text-[#faecdc]/65">
            Setiap perubahan otomatis menaikkan versi master untuk ditarik oleh perangkat POS kasir.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowAdd((s) => !s)}
          className="min-h-[42px] px-5 rounded-full text-xs font-semibold text-[#3b1a08] inline-flex items-center gap-1.5 shadow-md cursor-pointer self-start sm:self-center"
          style={{ background: 'linear-gradient(180deg, #e0a96d, #c9864a)' }}
        >
          <Plus className="w-4 h-4" />
          <span>{showAdd ? 'Tutup Form' : 'Tambah Menu Baru'}</span>
        </button>
      </section>

      {showAdd && (
        <form onSubmit={handleCreate} className="admin-card p-5 grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
          <div className="sm:col-span-2">
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-[#8a786b] mb-1">
              Nama Menu
            </label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Contoh: Espresso Tonic Toraja"
              className="w-full rounded-xl bg-white border border-[#2a1d15]/15 px-3.5 py-2 text-xs outline-none"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-[#8a786b] mb-1">
              Kategori
            </label>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="w-full rounded-xl bg-white border border-[#2a1d15]/15 px-3 py-2 text-xs outline-none"
            >
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
          <div className="flex gap-2">
            <div className="flex-1">
              <label className="block text-[11px] font-semibold uppercase tracking-wider text-[#8a786b] mb-1">
                Harga (Rp)
              </label>
              <input
                type="text"
                inputMode="numeric"
                value={priceText}
                onChange={(e) => setPriceText(e.target.value.replace(/\D/g, ''))}
                className="w-full rounded-xl bg-white border border-[#2a1d15]/15 px-3 py-2 text-xs font-bold tabular-nums outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={saving}
              className="rounded-xl bg-[#3a2619] text-[#fbf1e6] px-4 py-2 text-xs font-semibold cursor-pointer"
            >
              Simpan
            </button>
          </div>
        </form>
      )}

      {/* Filter Bar */}
      {undoMenu && (
        <div className="rounded-2xl bg-[#3a2619] text-[#fbf1e6] px-4 py-2.5 text-xs font-semibold flex items-center justify-between gap-3">
          <span>
            Menu <strong>{undoMenu.name}</strong> dihapus dari katalog aktif.
          </span>
          <button
            type="button"
            onClick={handleRestoreMenu}
            className="inline-flex items-center gap-1 rounded-full bg-[#D9A66C] text-[#1A100A] px-3.5 py-1 font-bold cursor-pointer shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Urungkan</span>
          </button>
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {['Semua', ...CATEGORIES].map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategoryFilter(cat)}
              className={`rounded-full px-4 py-1.5 text-xs font-semibold transition cursor-pointer ${
                categoryFilter === cat
                  ? 'bg-[#3a2619] text-[#f0cfa6]'
                  : 'bg-white/70 text-[#594336] hover:bg-white'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[#8a786b]" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari menu..."
            className="w-full rounded-full bg-white/80 border border-[#2a1d15]/10 pl-10 pr-4 py-2 text-xs outline-none"
          />
        </div>
      </div>

      {/* Table */}
      <div className="admin-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[#2a1d15]/10 text-[#8a786b]">
              <tr>
                <th className="px-5 py-3.5">Nama Menu</th>
                <th className="px-5 py-3.5">Kategori</th>
                <th className="px-5 py-3.5 text-right">Harga Jual</th>
                <th className="px-5 py-3.5 text-right">HPP Resep</th>
                <th className="px-5 py-3.5 text-right">Margin</th>
                <th className="px-5 py-3.5">Status</th>
                <th className="px-5 py-3.5 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#2a1d15]/8">
              {filtered.map((m) => (
                <tr key={m.id} className="hover:bg-white/50">
                  <td className="px-5 py-3.5 font-semibold text-[#2a1d15]">{m.name}</td>
                  <td className="px-5 py-3.5 text-[#594336]">{m.category}</td>
                  <td className="px-5 py-3.5 text-right font-semibold tabular-nums">
                    {formatRp(m.price)}
                  </td>
                  <td className="px-5 py-3.5 text-right tabular-nums text-[#594336]">
                    {formatRp(m.hpp)}
                  </td>
                  <td className="px-5 py-3.5 text-right font-bold tabular-nums text-[#163B28]">
                    {m.marginPercent.toFixed(1)}%
                  </td>
                  <td className="px-5 py-3.5">
                    <button
                      type="button"
                      onClick={() => handleToggleActive(m)}
                      className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold cursor-pointer ${
                        m.active
                          ? 'bg-[#163B28]/14 text-[#163B28]'
                          : 'bg-[#2a1d15]/10 text-[#8a786b]'
                      }`}
                    >
                      {m.active ? 'Aktif' : 'Nonaktif'}
                    </button>
                  </td>
                  <td className="px-5 py-3.5 text-right space-x-1.5 whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => onOpenRecipe(m.id)}
                      className="inline-flex items-center gap-1 rounded-full bg-[#3a2619] text-[#f0cfa6] px-3 py-1 text-[11px] font-semibold cursor-pointer"
                    >
                      <ChefHat className="w-3 h-3" />
                      <span>Resep</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(m)}
                      aria-label={confirmDeleteId === m.id ? `Konfirmasi hapus ${m.name}` : `Hapus ${m.name}`}
                      className={`inline-flex items-center justify-center gap-1 rounded-full transition cursor-pointer ${
                        confirmDeleteId === m.id
                          ? 'bg-rose-600 text-white px-3 py-1 text-[11px] font-bold shadow-sm'
                          : 'bg-rose-500/12 text-rose-700 p-1.5 hover:bg-rose-500/20'
                      }`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      {confirmDeleteId === m.id && <span>Yakin Hapus?</span>}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
