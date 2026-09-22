import { supabase, isSupabaseConfigured, RIVIENA_BUCKET } from "./supabase-init.js";

const LOGO_SRC = "./icons/icon-192.png";
const DEFAULT_PASSWORD = "riviena2026";

const appEl = document.getElementById("app");

function paintApp(html) {
  const active = document.activeElement;
  let focusInfo = null;
  if (active && active.dataset && active.dataset.bind && appEl.contains(active)) {
    focusInfo = { bind: active.dataset.bind, start: active.selectionStart, end: active.selectionEnd };
  }
  appEl.innerHTML = html;
  if (focusInfo) {
    const el = appEl.querySelector(`[data-bind="${focusInfo.bind}"]`);
    if (el) {
      el.focus();
      if (typeof el.setSelectionRange === "function" && focusInfo.start != null) {
        try {
          el.setSelectionRange(focusInfo.start, focusInfo.end);
        } catch (e) {}
      }
    }
  }
}

let state = {
  booting: true,
  authed: false,
  pwInput: "",
  loginError: "",
  adminPassword: DEFAULT_PASSWORD,

  years: [],
  yearsLoaded: false,
  newYear: { name: "" },
  editingYearId: null,
  yearSaving: false,

  expandedYearId: null,
  products: [],
  productsLoaded: false,
  newProduct: { name: "", description: "", price: "", compareAtPrice: "", imageFile: null, imagePreview: null, existingImageUrl: null },
  editingProductId: null,
  productSaving: false,

  toast: null,
};

function setState(patch) {
  state = { ...state, ...patch };
  render();
}

let toastTimer = null;
function showToast(msg, type = "info") {
  state.toast = { msg, type };
  render();
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    state.toast = null;
    render();
  }, 3200);
}

function esc(s) {
  return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
function money(n) {
  return `${Number(n || 0).toLocaleString("ar-EG")} ج.م`;
}

function resizeImageFile(file, maxWidth = 900, quality = 0.8) {
  return new Promise((resolve) => {
    const img = new Image();
    const reader = new FileReader();
    reader.onload = (e) => (img.src = e.target.result);
    img.onload = () => {
      const scale = Math.min(1, maxWidth / img.width);
      const canvas = document.createElement("canvas");
      canvas.width = img.width * scale;
      canvas.height = img.height * scale;
      canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
      canvas.toBlob((blob) => resolve(blob), "image/jpeg", quality);
    };
    reader.readAsDataURL(file);
  });
}

// ============================================================
// Boot + auth
// ============================================================
async function boot() {
  if (!isSupabaseConfigured) {
    paintApp(`
      <div class="fk-boot" style="text-align:center; padding:24px;">
        <img src="${LOGO_SRC}" class="fk-boot__logo" />
        <h2>محتاج خطوة أخيرة</h2>
        <p class="fk-muted" style="max-width:340px;">افتح ملف <b>supabase-init.js</b> وحط فيه <b>نفس</b> بيانات مشروع Supabase المستخدم في باقي تطبيقات EL RAED STORE.</p>
      </div>`);
    return;
  }
  try {
    const { data } = await supabase.from("settings").select("value").eq("key", "riviena_admin_password").maybeSingle();
    state.adminPassword = data ? data.value : DEFAULT_PASSWORD;
  } catch (e) {
    console.error(e);
  }
  state.booting = false;
  render();
}

function tryLogin() {
  if (state.pwInput === state.adminPassword) {
    state.authed = true;
    state.loginError = "";
    render();
    loadYears();
  } else {
    state.loginError = "كلمة المرور غير صحيحة";
    render();
  }
}

// ============================================================
// Years (فولدرات: 1 Year, 2 Year...)
// ============================================================
async function loadYears() {
  const { data } = await supabase.from("riviena_years").select("*").order("sort_order", { ascending: true });
  setState({ years: data || [], yearsLoaded: true });
}

async function saveYear() {
  const y = state.newYear;
  if (!y.name) return showToast("اكتب اسم السنة", "error");
  const payload = { name: y.name };
  let error;
  if (state.editingYearId) {
    ({ error } = await supabase.from("riviena_years").update(payload).eq("id", state.editingYearId));
  } else {
    ({ error } = await supabase.from("riviena_years").insert({ ...payload, is_active: true, sort_order: state.years.length }));
  }
  if (error) return showToast("حصل خطأ: " + error.message, "error");
  showToast(state.editingYearId ? "تم حفظ التعديلات ✅" : "تمت الإضافة ✅", "success");
  setState({ newYear: { name: "" }, editingYearId: null });
  loadYears();
}

function editYear(y) {
  setState({ editingYearId: y.id, newYear: { name: y.name } });
}
function cancelEditYear() {
  setState({ editingYearId: null, newYear: { name: "" } });
}

async function toggleYearActive(y) {
  const { error } = await supabase.from("riviena_years").update({ is_active: !y.is_active }).eq("id", y.id);
  if (error) return showToast("تعذر التحديث: " + error.message, "error");
  loadYears();
}

async function deleteYear(id) {
  if (!confirm("حذف السنة دي؟ كل المنتجات اللي جواها هتتحذف معاها")) return;
  const { error } = await supabase.from("riviena_years").delete().eq("id", id);
  if (error) return showToast("تعذر الحذف: " + error.message, "error");
  loadYears();
}

function toggleExpandYear(yearId) {
  const opening = state.expandedYearId !== yearId;
  setState({
    expandedYearId: opening ? yearId : null,
    editingProductId: null,
    newProduct: { name: "", description: "", price: "", compareAtPrice: "", imageFile: null, imagePreview: null, existingImageUrl: null },
  });
  if (opening) loadProducts(yearId);
}

// ============================================================
// Products (جوه كل سنة)
// ============================================================
async function loadProducts(yearId) {
  const { data } = await supabase.from("riviena_products").select("*").eq("year_id", yearId).order("created_at", { ascending: false });
  setState({ products: data || [], productsLoaded: true });
}

async function handleProductImage(file) {
  const resized = await resizeImageFile(file);
  setState({ newProduct: { ...state.newProduct, imageFile: resized, imagePreview: URL.createObjectURL(resized) } });
}

async function saveProduct() {
  const p = state.newProduct;
  if (!p.name || !p.price) return showToast("اكتب اسم المنتج والسعر", "error");
  setState({ productSaving: true });
  try {
    let imageUrl = p.existingImageUrl || null;
    if (p.imageFile) {
      const fileName = `${Date.now()}-${Math.random().toString(36).slice(2)}.jpg`;
      const { error: upErr } = await supabase.storage.from(RIVIENA_BUCKET).upload(fileName, p.imageFile, { contentType: "image/jpeg" });
      if (upErr) throw upErr;
      imageUrl = supabase.storage.from(RIVIENA_BUCKET).getPublicUrl(fileName).data.publicUrl;
    }
    const payload = {
      name: p.name,
      description: p.description,
      price: Number(String(p.price).replace(/[^\d.]/g, "")) || 0,
      compare_at_price: p.compareAtPrice ? Number(String(p.compareAtPrice).replace(/[^\d.]/g, "")) || null : null,
      image_url: imageUrl,
      year_id: state.expandedYearId,
    };
    if (state.editingProductId) {
      const { error } = await supabase.from("riviena_products").update(payload).eq("id", state.editingProductId);
      if (error) throw error;
    } else {
      const { error } = await supabase.from("riviena_products").insert({ ...payload, is_visible: true });
      if (error) throw error;
    }
    showToast("تم الحفظ ✅", "success");
    setState({
      productSaving: false,
      editingProductId: null,
      newProduct: { name: "", description: "", price: "", compareAtPrice: "", imageFile: null, imagePreview: null, existingImageUrl: null },
    });
    loadProducts(state.expandedYearId);
  } catch (e) {
    setState({ productSaving: false });
    showToast("حصل خطأ: " + (e && e.message ? e.message : e), "error");
  }
}

function editProduct(p) {
  setState({
    editingProductId: p.id,
    newProduct: { name: p.name, description: p.description, price: p.price, compareAtPrice: p.compare_at_price || "", imageFile: null, imagePreview: p.image_url, existingImageUrl: p.image_url },
  });
}

async function toggleProductVisibility(p) {
  const { error } = await supabase.from("riviena_products").update({ is_visible: !p.is_visible }).eq("id", p.id);
  if (error) return showToast("تعذر التحديث: " + error.message, "error");
  loadProducts(state.expandedYearId);
}

async function deleteProduct(id) {
  if (!confirm("حذف المنتج ده؟")) return;
  const { error } = await supabase.from("riviena_products").delete().eq("id", id);
  if (error) return showToast("تعذر الحذف: " + error.message, "error");
  loadProducts(state.expandedYearId);
}

// ============================================================
// Render
// ============================================================
function render() {
  if (state.booting) {
    paintApp(`<div class="fk-boot"><img src="${LOGO_SRC}" class="fk-boot__logo" /><div class="fk-boot__spinner"></div><p class="fk-muted">جارِ التحميل…</p></div>`);
    return;
  }
  if (!state.authed) {
    paintApp(`
      <main class="fk-main" style="padding-top:60px;">
        <div class="fk-panel fk-panel--narrow fk-panel--center">
          <img src="${LOGO_SRC}" style="width:70px;height:70px;border-radius:50%;margin-bottom:10px;" />
          <h2>لوحة تحكم Riviena</h2>
          <p class="fk-muted">مستقلة تمامًا عن لوحة إدارة EL RAED STORE</p>
          <label class="fk-field"><span>كلمة المرور</span><input type="password" dir="ltr" value="${esc(state.pwInput)}" data-bind="pwInput" data-enter="login" /></label>
          ${state.loginError ? `<div class="fk-error">${esc(state.loginError)}</div>` : ""}
          <button class="fk-btn fk-btn--primary fk-btn--block" data-action="login">دخول</button>
        </div>
      </main>`);
    return;
  }

  let html = `
    <main class="fk-main">
      <div style="display:flex; align-items:center; gap:10px; padding:16px 0;">
        <img src="${LOGO_SRC}" style="width:34px;height:34px;border-radius:50%;" />
        <h2 style="margin:0;">منتجات Riviena</h2>
      </div>
      <p class="fk-muted" style="margin-top:-10px;">أضف سنة (فولدر) زي "1 Year" أو "2 Year"، وبعدين افتحها وضيف المنتجات جواها</p>
      <div class="fk-panel">
        <h3>${state.editingYearId ? "تعديل السنة" : "إضافة سنة جديدة"}</h3>
        <div style="display:flex; gap:10px; align-items:flex-end;">
          <label class="fk-field" style="flex:1; margin-bottom:0;"><span>اسم السنة</span><input dir="ltr" value="${esc(state.newYear.name)}" data-bind="newYear.name" placeholder="مثال: 1 Year" /></label>
          <button class="fk-btn fk-btn--primary" ${state.yearSaving ? "disabled" : ""} data-action="save-year">${state.editingYearId ? "حفظ" : "إضافة"}</button>
          ${state.editingYearId ? `<button class="fk-btn fk-btn--ghost" data-action="cancel-edit-year">إلغاء</button>` : ""}
        </div>
      </div>
      ${
        !state.yearsLoaded
          ? `<p class="fk-muted">جارِ التحميل…</p>`
          : state.years.length === 0
          ? `<div class="fk-empty">لسه معملتش أي سنة</div>`
          : state.years.map((y) => renderYearCard(y)).join("")
      }
    </main>`;

  if (state.toast) html += `<div class="fk-toast fk-toast--${state.toast.type}">${esc(state.toast.msg)}</div>`;
  paintApp(html);
}

function renderYearCard(y) {
  const isExpanded = state.expandedYearId === y.id;
  const p = state.newProduct;
  return `
    <div class="fk-panel">
      <div style="display:flex; justify-content:space-between; align-items:center;">
        <b style="font-size:16px;">📁 ${esc(y.name)}</b>
        <div style="display:flex; gap:8px;">
          <button class="fk-toggle ${y.is_active ? "is-on" : ""}" data-action="toggle-year" data-id="${y.id}"></button>
          <button class="fk-btn fk-btn--sm" data-action="toggle-year-products" data-id="${y.id}">المنتجات ${isExpanded ? "▲" : "▼"}</button>
          <button class="fk-btn fk-btn--sm" data-action="edit-year" data-id="${y.id}">تعديل</button>
          <button class="fk-btn fk-btn--sm fk-btn--danger" data-action="delete-year" data-id="${y.id}">حذف</button>
        </div>
      </div>
      ${
        isExpanded
          ? `
      <div style="border-top:1px solid var(--border-hair); margin-top:14px; padding-top:14px;">
        <h3>${state.editingProductId ? "تعديل منتج" : "إضافة منتج جديد"}</h3>
        <div style="display:grid; grid-template-columns:1fr 1fr; gap:12px;">
          <label class="fk-field"><span>اسم المنتج</span><input value="${esc(p.name)}" data-bind="newProduct.name" /></label>
          <label class="fk-field"><span>السعر</span><input type="text" inputmode="decimal" dir="ltr" value="${esc(p.price)}" data-bind="newProduct.price" /></label>
          <label class="fk-field"><span>السعر قبل الخصم (اختياري)</span><input type="text" inputmode="decimal" dir="ltr" value="${esc(p.compareAtPrice)}" data-bind="newProduct.compareAtPrice" /></label>
          <label class="fk-field"><span>صورة المنتج</span><input type="file" accept="image/*" data-action="product-image" /></label>
        </div>
        <label class="fk-field"><span>الوصف (اختياري)</span><textarea rows="2" data-bind="newProduct.description">${esc(p.description)}</textarea></label>
        ${p.imagePreview ? `<img src="${p.imagePreview}" style="width:70px;border-radius:8px;margin-bottom:10px;" />` : ""}
        <button class="fk-btn fk-btn--primary fk-btn--sm" ${state.productSaving ? "disabled" : ""} data-action="save-product">${state.productSaving ? "جارِ الحفظ…" : state.editingProductId ? "حفظ التعديلات" : "إضافة المنتج"}</button>
        ${state.editingProductId ? `<button class="fk-btn fk-btn--ghost fk-btn--sm" data-action="cancel-edit-product">إلغاء</button>` : ""}
        ${
          !state.productsLoaded
            ? `<p class="fk-muted" style="margin-top:10px;">جارِ التحميل…</p>`
            : state.products.length === 0
            ? `<p class="fk-muted" style="margin-top:10px;">لسه مفيش منتجات في السنة دي</p>`
            : `<table class="fk-table" style="margin-top:12px;">
                <thead><tr><th>الصورة</th><th>الاسم</th><th>السعر</th><th>ظاهر</th><th></th></tr></thead>
                <tbody>
                  ${state.products
                    .map(
                      (pr) => `<tr>
                        <td><img class="fk-thumb" src="${esc(pr.image_url || "")}" onerror="this.style.opacity=0" /></td>
                        <td>${esc(pr.name)}</td>
                        <td>${money(pr.price)}</td>
                        <td><button class="fk-toggle ${pr.is_visible ? "is-on" : ""}" data-action="toggle-product" data-id="${pr.id}"></button></td>
                        <td>
                          <button class="fk-btn fk-btn--sm" data-action="edit-product" data-id="${pr.id}">تعديل</button>
                          <button class="fk-btn fk-btn--sm fk-btn--danger" data-action="delete-product" data-id="${pr.id}">حذف</button>
                        </td>
                      </tr>`
                    )
                    .join("")}
                </tbody>
              </table>`
        }
      </div>`
          : ""
      }
    </div>`;
}

// ============================================================
// Event wiring
// ============================================================
function setByPath(obj, path, value) {
  const parts = path.split(".");
  let cur = obj;
  for (let i = 0; i < parts.length - 1; i++) cur = cur[parts[i]];
  cur[parts[parts.length - 1]] = value;
}

appEl.addEventListener("input", (e) => {
  const bindPath = e.target.dataset && e.target.dataset.bind;
  if (!bindPath) return;
  setByPath(state, bindPath, e.target.value);
  render();
});

appEl.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && e.target.dataset && e.target.dataset.enter === "login") tryLogin();
});

appEl.addEventListener("change", (e) => {
  if (e.target.dataset && e.target.dataset.action === "product-image") {
    const file = e.target.files[0];
    if (file) handleProductImage(file);
  }
});

appEl.addEventListener("click", (e) => {
  const el = e.target.closest("[data-action]");
  if (!el) return;
  switch (el.dataset.action) {
    case "login":
      tryLogin();
      break;
    case "save-year":
      saveYear();
      break;
    case "edit-year":
      editYear(state.years.find((y) => y.id === el.dataset.id));
      break;
    case "cancel-edit-year":
      cancelEditYear();
      break;
    case "toggle-year":
      toggleYearActive(state.years.find((y) => y.id === el.dataset.id));
      break;
    case "delete-year":
      deleteYear(el.dataset.id);
      break;
    case "toggle-year-products":
      toggleExpandYear(el.dataset.id);
      break;
    case "save-product":
      saveProduct();
      break;
    case "edit-product":
      editProduct(state.products.find((p) => p.id === el.dataset.id));
      break;
    case "cancel-edit-product":
      setState({ editingProductId: null, newProduct: { name: "", description: "", price: "", compareAtPrice: "", imageFile: null, imagePreview: null, existingImageUrl: null } });
      break;
    case "toggle-product":
      toggleProductVisibility(state.products.find((p) => p.id === el.dataset.id));
      break;
    case "delete-product":
      deleteProduct(el.dataset.id);
      break;
  }
});

boot();
