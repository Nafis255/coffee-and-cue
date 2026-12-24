import { useEffect, useMemo, useRef, useState } from 'react';
import { ChefHat, ImagePlus, Pencil, Plus, RotateCcw, Search, Trash2, X } from 'lucide-react';
import { api, formatRp, type ApiMenuItem } from '../lib/api.js';

interface A3MenuManagerProps {
  menus: ApiMenuItem[];
  onRefresh: () => Promise<void>;
  onOpenRecipe: (menuId: string) => void;
}

const DEFAULT_CATEGORIES = ['Kopi Signature', 'Non-Kopi', 'Makanan', 'Cemilan'];
const TAX_LABELS: Record<'fnb' | 'hiburan' | 'hiburan_khusus', string> = {
  fnb: 'PBJT F&B',
  hiburan: 'PBJT Hiburan',
  hiburan_khusus: 'PBJT Hiburan Khusus',
};

function resolveFallbackMenuImage(category: string): string {
  const c = category.toLowerCase();
  if (
    c.includes('makan') ||
    c.includes('cemil') ||
    c.includes('snack') ||
    c.includes('food') ||
    c.includes('platter') ||
    c.includes('toast') ||
    c.includes('dessert') ||
    c.includes('pastry')
  ) {
    return '/images/v2/fallback-food.svg';
  }
  return '/images/v2/fallback-drink.svg';
}

async function compressImageToDataUrl(file: File, maxDim = 480): Promise<string> {
  const bitmapUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Gagal membaca file gambar'));
      el.src = bitmapUrl;
    });
    const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
    const w = Math.max(1, Math.round(img.width * scale));
    const h = Math.max(1, Math.round(img.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas tidak tersedia');
    ctx.drawImage(img, 0, 0, w, h);
    return canvas.toDataURL('image/jpeg', 0.82);
  } finally {
    URL.revokeObjectURL(bitmapUrl);
  }
}

export function A3MenuManager({ menus, onRefresh, onOpenRecipe }: A3MenuManagerProps) {
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('Semua');
  const [showAdd, setShowAdd] = useState(false);
  const [name, setName] = useState('');
  const [category, setCategory] = useState<string>('Kopi Signature');
  const [customCategory, setCustomCategory] = useState('');
  const [priceText, setPriceText] = useState('32000');
  const [taxCategory, setTaxCategory] = useState<'fnb' | 'hiburan' | 'hiburan_khusus'>('fnb');
  const [imageUrl, setImageUrl] = useState('');
  const [saving, setSaving] = useState(false);

  // Edit state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editCategory, setEditCategory] = useState('');
  const [editCustomCategory, setEditCustomCategory] = useState('');
  const [editPriceText, setEditPriceText] = useState('');
  const [editTaxCategory, setEditTaxCategory] = useState<'fnb' | 'hiburan' | 'hiburan_khusus'>('fnb');
  const [editImageUrl, setEditImageUrl] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [undoMenu, setUndoMenu] = useState<{ id: string; name: string } | null>(null);
  const undoTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (undoTimerRef.current !== null) window.clearTimeout(undoTimerRef.current);
    };
  }, []);

  const categories = useMemo(() => {
    const set = new Set<string>(DEFAULT_CATEGORIES);
    for (const m of menus) {
      if (m.category.trim()) set.add(m.category.trim());
    }
    return Array.from(set);
  }, [menus]);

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
    const resolvedCategory =
      category === '__custom__' ? customCategory.trim() : category.trim();
    if (!name.trim() || !resolvedCategory || price <= 0) return;
    setSaving(true);
    setErrorMsg(null);
    try {
      await api.createMenuItem({
        name: name.trim(),
        category: resolvedCategory,
        price,
        taxCategory,
        imageUrl: imageUrl.trim() || null,
        active: true,
      });
      setName('');
      setCustomCategory('');
      setImageUrl('');
      if (category === '__custom__') setCategory(resolvedCategory);
      setShowAdd(false);
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menambah menu baru');
    } finally {
      setSaving(false);
    }
  };

  const startEdit = (item: ApiMenuItem) => {
    setEditingId(item.id);
    setEditName(item.name);
    setEditCategory(item.category);
    setEditCustomCategory('');
    setEditPriceText(String(item.price));
    setEditTaxCategory(item.taxCategory);
    setEditImageUrl(item.imageUrl ?? '');
    setErrorMsg(null);
  };

  const handleImageFileChange = async (
    file: File | undefined,
    setter: (val: string) => void
  ) => {
    if (!file) return;
    setErrorMsg(null);
    try {
      const dataUrl = await compressImageToDataUrl(file);
      setter(dataUrl);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memproses gambar');
    }
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingId) return;
    const price = Number.parseInt(editPriceText.replace(/\D/g, '') || '0', 10);
    const resolvedCategory =
      editCategory === '__custom__' ? editCustomCategory.trim() : editCategory.trim();
    if (!editName.trim() || !resolvedCategory || price <= 0) return;
    setSavingEdit(true);
    setErrorMsg(null);
    try {
      await api.updateMenuItem(editingId, {
        name: editName.trim(),
        category: resolvedCategory,
        price,
        taxCategory: editTaxCategory,
        imageUrl: editImageUrl.trim() || null,
      });
      setEditingId(null);
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memperbarui menu');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleToggleActive = async (item: ApiMenuItem) => {
    setErrorMsg(null);
    try {
      await api.updateMenuItem(item.id, { active: !item.active });
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal mengubah status menu');
    }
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
    setErrorMsg(null);
    try {
      await api.deleteMenuItem(item.id);
      setUndoMenu({ id: item.id, name: item.name });
      if (undoTimerRef.current !== null) window.clearTimeout(undoTimerRef.current);
      undoTimerRef.current = window.setTimeout(() => setUndoMenu(null), 5000);
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menghapus menu');
    }
  };

  const handleRestoreMenu = async () => {
    if (!undoMenu) return;
    const target = undoMenu;
    setUndoMenu(null);
    if (undoTimerRef.current !== null) window.clearTimeout(undoTimerRef.current);
    setErrorMsg(null);
    try {
      await api.restoreMenuItem(target.id);
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal mengembalikan menu');
    }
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

      {errorMsg && (
        <div className="rounded-2xl bg-rose-600/15 border border-rose-600/30 px-4 py-2.5 text-xs font-semibold text-rose-800">
          {errorMsg}
        </div>
      )}

      {showAdd && (
        <form onSubmit={handleCreate} className="admin-card p-5 grid grid-cols-1 sm:grid-cols-6 gap-3 items-end">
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
              {categories.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
              <option value="__custom__">+ Kategori baru...</option>
            </select>
            {category === '__custom__' && (
              <input
                type="text"
                required
                value={customCategory}
                onChange={(e) => setCustomCategory(e.target.value)}
                placeholder="Nama kategori baru"
                className="mt-1.5 w-full rounded-xl bg-white border border-[#a0673f]/40 px-3 py-1.5 text-xs outline-none"
              />
            )}
          </div>
          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-[#8a786b] mb-1">
              Kategori Pajak
            </label>
            <select
              value={taxCategory}
              onChange={(e) =>
                setTaxCategory(e.target.value as 'fnb' | 'hiburan' | 'hiburan_khusus')
              }
              className="w-full rounded-xl bg-white border border-[#2a1d15]/15 px-3 py-2 text-xs outline-none"
            >
              <option value="fnb">PBJT F&amp;B</option>
              <option value="hiburan">PBJT Hiburan</option>
              <option value="hiburan_khusus">PBJT Hiburan Khusus</option>
            </select>
          </div>
          <div className="sm:col-span-2 flex gap-2">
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
              className="rounded-xl bg-[#3a2619] text-[#fbf1e6] px-4 py-2 text-xs font-semibold cursor-pointer self-end h-[34px]"
            >
              Simpan
            </button>
          </div>
          <div className="sm:col-span-6 pt-2 border-t border-[#2a1d15]/10 flex flex-wrap items-center gap-3">
            <img
              src={imageUrl.trim() || resolveFallbackMenuImage(category === '__custom__' ? customCategory : category)}
              alt="Pratinjau menu baru"
              className="w-12 h-12 rounded-xl object-cover border border-[#2a1d15]/15 shrink-0"
            />
            <div className="flex-1 min-w-[200px]">
              <label className="block text-[11px] font-semibold uppercase tracking-wider text-[#8a786b] mb-1">
                Foto Menu (Opsional, kosong = fallback studio otomatis)
              </label>
              <input
                type="text"
                value={imageUrl}
                onChange={(e) => setImageUrl(e.target.value)}
                placeholder="Tempel URL gambar atau klik Unggah Foto..."
                className="w-full rounded-xl bg-white border border-[#2a1d15]/15 px-3 py-1.5 text-xs outline-none"
              />
            </div>
            <label className="inline-flex items-center gap-1.5 rounded-xl bg-[#2a1d15]/8 hover:bg-[#2a1d15]/15 text-[#2a1d15] px-3.5 py-2 text-xs font-semibold cursor-pointer self-end">
              <ImagePlus className="w-3.5 h-3.5" />
              <span>Unggah Foto</span>
              <input
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => void handleImageFileChange(e.target.files?.[0], setImageUrl)}
              />
            </label>
            {imageUrl && (
              <button
                type="button"
                onClick={() => setImageUrl('')}
                className="inline-flex items-center gap-1 rounded-xl bg-rose-600/12 text-rose-800 px-3 py-2 text-xs font-semibold cursor-pointer self-end"
              >
                <X className="w-3.5 h-3.5" />
                <span>Hapus Foto</span>
              </button>
            )}
          </div>
        </form>
      )}

      {editingId && (
        <form
          onSubmit={handleSaveEdit}
          className="admin-card p-5 border border-[#a0673f]/30 grid grid-cols-1 sm:grid-cols-6 gap-3 items-end"
        >
          <div className="sm:col-span-6 flex items-center justify-between">
            <span className="text-xs font-bold text-[#2a1d15]">Ubah Detail Menu</span>
            <button
              type="button"
              onClick={() => setEditingId(null)}
              className="text-xs font-semibold text-[#8a786b] hover:text-[#2a1d15] cursor-pointer"
            >
              Batal
            </button>
          </div>
          <div className="sm:col-span-2">
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-[#8a786b] mb-1">
              Nama Menu
            </label>
            <input
              type="text"
              required
              value={editName}
              onChange={(e) => setEditName(e.target.value)}
              className="w-full rounded-xl bg-white border border-[#2a1d15]/15 px-3.5 py-2 text-xs outline-none"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-[#8a786b] mb-1">
              Kategori
            </label>
            <select
              value={editCategory}
              onChange={(e) => setEditCategory(e.target.value)}
              className="w-full rounded-xl bg-white border border-[#2a1d15]/15 px-3 py-2 text-xs outline-none"
            >
              {categories.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
              <option value="__custom__">+ Kategori baru...</option>
            </select>
            {editCategory === '__custom__' && (
              <input
                type="text"
                required
                value={editCustomCategory}
                onChange={(e) => setEditCustomCategory(e.target.value)}
                placeholder="Nama kategori baru"
                className="mt-1.5 w-full rounded-xl bg-white border border-[#a0673f]/40 px-3 py-1.5 text-xs outline-none"
              />
            )}
          </div>
          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-[#8a786b] mb-1">
              Kategori Pajak
            </label>
            <select
              value={editTaxCategory}
              onChange={(e) =>
                setEditTaxCategory(e.target.value as 'fnb' | 'hiburan' | 'hiburan_khusus')
              }
              className="w-full rounded-xl bg-white border border-[#2a1d15]/15 px-3 py-2 text-xs outline-none"
            >
              <option value="fnb">PBJT F&amp;B</option>
              <option value="hiburan">PBJT Hiburan</option>
              <option value="hiburan_khusus">PBJT Hiburan Khusus</option>
            </select>
          </div>
          <div className="sm:col-span-2 flex gap-2">
            <div className="flex-1">
              <label className="block text-[11px] font-semibold uppercase tracking-wider text-[#8a786b] mb-1">
                Harga Jual (Rp)
              </label>
              <input
                type="text"
                inputMode="numeric"
                value={editPriceText}
                onChange={(e) => setEditPriceText(e.target.value.replace(/\D/g, ''))}
                className="w-full rounded-xl bg-white border border-[#2a1d15]/15 px-3 py-2 text-xs font-bold tabular-nums outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={savingEdit}
              className="rounded-xl bg-[#3a2619] text-[#f0cfa6] px-4 py-2 text-xs font-semibold cursor-pointer self-end h-[34px]"
            >
              {savingEdit ? 'Menyimpan...' : 'Perbarui'}
            </button>
          </div>
          <div className="sm:col-span-6 pt-2 border-t border-[#2a1d15]/10 flex flex-wrap items-center gap-3">
            <img
              src={editImageUrl.trim() || resolveFallbackMenuImage(editCategory === '__custom__' ? editCustomCategory : editCategory)}
              alt="Pratinjau ubah foto menu"
              className="w-12 h-12 rounded-xl object-cover border border-[#2a1d15]/15 shrink-0"
            />
            <div className="flex-1 min-w-[200px]">
              <label className="block text-[11px] font-semibold uppercase tracking-wider text-[#8a786b] mb-1">
                Foto Menu (Opsional)
              </label>
              <input
                type="text"
                value={editImageUrl}
                onChange={(e) => setEditImageUrl(e.target.value)}
                placeholder="Tempel URL gambar atau klik Unggah Foto..."
                className="w-full rounded-xl bg-white border border-[#2a1d15]/15 px-3 py-1.5 text-xs outline-none"
              />
            </div>
            <label className="inline-flex items-center gap-1.5 rounded-xl bg-[#2a1d15]/8 hover:bg-[#2a1d15]/15 text-[#2a1d15] px-3.5 py-2 text-xs font-semibold cursor-pointer self-end">
              <ImagePlus className="w-3.5 h-3.5" />
              <span>Unggah Foto</span>
              <input
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => void handleImageFileChange(e.target.files?.[0], setEditImageUrl)}
              />
            </label>
            {editImageUrl && (
              <button
                type="button"
                onClick={() => setEditImageUrl('')}
                className="inline-flex items-center gap-1 rounded-xl bg-rose-600/12 text-rose-800 px-3 py-2 text-xs font-semibold cursor-pointer self-end"
              >
                <X className="w-3.5 h-3.5" />
                <span>Hapus Foto</span>
              </button>
            )}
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
          {['Semua', ...categories].map((cat) => (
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
                  <td className="px-5 py-3.5 font-semibold text-[#2a1d15]">
                    <div className="flex items-center gap-3">
                      <img
                        src={m.imageUrl || resolveFallbackMenuImage(m.category)}
                        alt={m.name}
                        className="w-9 h-9 rounded-lg object-cover border border-[#2a1d15]/12 shrink-0"
                        onError={(e) => {
                          const fb = resolveFallbackMenuImage(m.category);
                          if (!e.currentTarget.src.endsWith(fb)) e.currentTarget.src = fb;
                        }}
                      />
                      <div>
                        <div>{m.name}</div>
                        <div className="text-[10px] font-normal text-[#8a786b]">
                          {TAX_LABELS[m.taxCategory]}
                        </div>
                      </div>
                    </div>
                  </td>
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
                      onClick={() => startEdit(m)}
                      className="inline-flex items-center gap-1 rounded-full bg-[#2a1d15]/8 hover:bg-[#2a1d15]/14 text-[#2a1d15] px-2.5 py-1 text-[11px] font-semibold cursor-pointer"
                    >
                      <Pencil className="w-3 h-3" />
                      <span>Ubah</span>
                    </button>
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
