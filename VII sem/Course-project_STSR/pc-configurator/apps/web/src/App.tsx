import { NumericInput, PageInput } from "./NumericInput";
import { componentImageUrls, decimal, invalidPriceRange, validHttpUrl } from "./validation";
import { useEffect, useMemo, useRef, useState } from "react";
import type { FormEvent, MouseEvent } from "react";
import { AdditionalSpecifications, extraRows, extraValues, type ExtraRow } from "./AdditionalSpecifications";
import {
  Activity,
  ArrowRight,
  Cpu,
  Plus,
  ShieldCheck,
  Search,
  SlidersHorizontal,
  X,
  Trash2,
  LogIn,
  LogOut,
  Save,
  Bookmark,
  Minus,
  AlertTriangle,
  CheckCircle2,
  Info,
  ChevronLeft,
  ChevronRight,
  Camera,
  Settings,
} from "lucide-react";
import { CatalogCard } from "./catalog/CatalogCard";
import { categoryIcons } from "./catalog/icons";
import { categorySpecificationFilters, characteristicFilters, characteristicValues } from "./catalog/filters";
import { getComponentImages, getPriceOffers } from "./catalog/media";
import {
  activeRequirements,
  getSpecificationEntries,
  groupSpecifications,
  readSpecifications,
  specificationLabels,
} from "./catalog/specifications";
import type { Category, ComponentItem } from "./catalog/types";

type HealthResponse = { status: string; service: string; timestamp: string };
type AuthUser = {
  id: string;
  email: string;
  displayName: string | null;
  avatarUrl: string | null;
  role: "USER" | "ADMIN";
};

type RealtimeChange = {
  resource: "catalog" | "categories" | "configurations" | "profile" | "administration";
  ownerId?: string;
};

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
type SavedConfiguration = {
  id: string;
  name: string;
  createdAt: string;
  updatedAt?: string;
  components: ComponentItem[];
  totalPrice: number;
  totalPowerW: number;
  compatibilityStatus?: CompatibilityResult["status"];
  compatibilityErrorCount?: number;
};
type ComponentForm = {
  categoryId: string;
  manufacturer: string;
  model: string;
  description: string;
  price: string;
  requiredValues: Record<string, string>;
  extras: ExtraRow[];
  imageUrl: string;
  imageUrls: string;
};
type CompatibilityFinding = {
  level: "error" | "warning" | "info";
  rule: string;
  rules: string[];
  count: number;
  message: string;
};
type CompatibilityResult = {
  status: "compatible" | "incompatible";
  findings: CompatibilityFinding[];
  driveLimits: Record<string, { connector: string; max: number }>;
  ramLimits: Record<string, number>;
  ramCapacityLimits: Record<string, number>;
};
type ReplacementSuggestion = {
  targetComponentId: string;
  rule: string;
  candidates: Array<{ component: ComponentItem; improvement: "better" | "equal" | "compatible"; priceDifferencePercent: number }>;
  priceMatch?: "within-range" | "nearest";
  message: string | null;
};
type AdminUser = {
  id: string;
  email: string;
  displayName: string | null;
  role: "USER" | "ADMIN";
  createdAt: string;
  configurationCount: number;
};
type AdminConfiguration = {
  id: string;
  name: string;
  ownerId: string;
  ownerEmail: string;
  ownerName: string | null;
  componentCount: number;
  components: ComponentItem[];
  totalPrice: number;
  totalPowerW: number;
  createdAt: string;
  updatedAt: string;
};
const enrichmentStageLabels: Record<string, string> = {
  icecat: 'Изображения Icecat / Onliner',
  'onliner-part-numbers': 'Артикулы товаров Onliner',
  opendb: 'Характеристики BuildCores OpenDB',
  'icecat-specifications': 'Характеристики Open Icecat',
};

function formatRemainingTime(seconds: number | undefined): string | null {
  if (seconds == null || !Number.isFinite(seconds) || seconds < 1) return null;
  const rounded = Math.ceil(seconds);
  if (rounded < 60) return `≈ ${rounded} сек.`;
  const minutes = Math.floor(rounded / 60);
  const restSeconds = rounded % 60;
  if (minutes < 60) return `≈ ${minutes} мин${restSeconds >= 30 ? ' 30 сек.' : ''}`;
  const hours = Math.floor(minutes / 60);
  return `≈ ${hours} ч ${minutes % 60} мин`;
}

const emptyForm: ComponentForm = {
  categoryId: "",
  manufacturer: "",
  model: "",
  description: "",
  price: "",
  requiredValues: {},
  extras: extraRows({}, specificationLabels),
  imageUrl: "",
  imageUrls: "",
};
const multiQuantityCategories = new Set(["ram", "cooling", "storage"]);
const needsBoardCapacity = (item: ComponentItem) => item.category === "ram" || item.category === "storage";

async function fetchQuantityLimits(componentIds: string[], candidateIds: string[], signal?: AbortSignal): Promise<Record<string, number>> {
  const response = await fetch('/api/v1/components/quantity-limits', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ componentIds, candidateIds }), signal,
  });
  if (!response.ok) throw new Error('Не удалось получить ограничения по количеству комплектующих.');
  return response.json();
}
const catalogPageSize = 24;

function App() {
  const [apiStatus, setApiStatus] = useState<"checking" | "online" | "offline">(
    "checking",
  );
  const [categories, setCategories] = useState<Category[]>([]);
  const [components, setComponents] = useState<ComponentItem[]>([]);
  const [categoryCounts, setCategoryCounts] = useState<Record<string, number>>(
    {},
  );
  const [detailsItem, setDetailsItem] = useState<ComponentItem | null>(null);
  const detailSpecs = useMemo(() => detailsItem ? getSpecificationEntries(detailsItem) : [], [detailsItem]);
  const detailImages = useMemo(() => detailsItem ? getComponentImages(detailsItem) : [], [detailsItem]);
  const detailOffers = useMemo(() => detailsItem ? getPriceOffers(detailsItem) : [], [detailsItem]);
  const [detailsImageIndex, setDetailsImageIndex] = useState(0);
  const [search, setSearch] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [characteristicMin, setCharacteristicMin] = useState("");
  const [characteristicMax, setCharacteristicMax] = useState("");
  const [manufacturerFilters, setManufacturerFilters] = useState<string[]>([]);
  const [specificationFilters, setSpecificationFilters] = useState<Record<string, string>>({});
  const [specificationFilterOptions, setSpecificationFilterOptions] = useState<Record<string, string[]>>({});
  const [manufacturerMenuOpen, setManufacturerMenuOpen] = useState(false);
  const [catalogSort, setCatalogSort] = useState<'name' | 'price-asc' | 'price-desc'>('name');
  const [minPrice, setMinPrice] = useState("");
  const [maxPrice, setMaxPrice] = useState("");
  const priceRangeError = invalidPriceRange(minPrice, maxPrice);
  const [catalogPage, setCatalogPage] = useState(1);
  const [catalogTotal, setCatalogTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ComponentItem | null>(null);
  const [form, setForm] = useState<ComponentForm>(emptyForm);
  const [componentFormError, setComponentFormError] = useState("");
  const formCategory = categories.find(c => c.id === form.categoryId);
  const requiredFields = formCategory?.requiredSpecifications ?? [];
  const activeFields = activeRequirements(requiredFields, form.requiredValues);
  const [saving, setSaving] = useState(false);
  const [authUser, setAuthUser] = useState<AuthUser | null>(() => {
    try {
      const raw = localStorage.getItem("pc-configurator-user");
      return raw ? (JSON.parse(raw) as AuthUser) : null;
    } catch {
      return null;
    }
  });
  const [authToken, setAuthToken] = useState<string>(
    () => localStorage.getItem("pc-configurator-token") ?? "",
  );
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authMode, setAuthMode] = useState<"login" | "register">("login");
  const [authEmail, setAuthEmail] = useState("");
  const [authPassword, setAuthPassword] = useState("");
  const [authError, setAuthError] = useState("");
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [profileModalOpen, setProfileModalOpen] = useState(false);
  const [profileEmail, setProfileEmail] = useState("");
  const [profileDisplayName, setProfileDisplayName] = useState("");
  const [profileCurrentPassword, setProfileCurrentPassword] = useState("");
  const [profileNewPassword, setProfileNewPassword] = useState("");
  const [profileAvatarUrl, setProfileAvatarUrl] = useState<string | null>(null);
  const [profileError, setProfileError] = useState("");
  const [profileBusy, setProfileBusy] = useState(false);
  const [selectedComponents, setSelectedComponents] = useState<ComponentItem[]>(
    [],
  );
  const [compatibility, setCompatibility] =
    useState<(CompatibilityResult & { selection: ComponentItem[] }) | null>(null);
  const [compatibilityError, setCompatibilityError] = useState("");
  const quantityRequest = useMemo(() => {
    const visible = detailsItem ? [...components, detailsItem] : components;
    return {
      componentIds: selectedComponents.map(item => item.id),
      candidateIds: [...new Set(visible.filter(needsBoardCapacity).map(item => item.id))],
    };
  }, [components, detailsItem, selectedComponents]);
  const [quantityLimits, setQuantityLimits] = useState<{ request: typeof quantityRequest; values: Record<string, number> } | null>(null);
  const [quantityError, setQuantityError] = useState("");
  const selectedQuantities = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of selectedComponents) counts.set(item.id, (counts.get(item.id) ?? 0) + 1);
    return counts;
  }, [selectedComponents]);
  const hasSelectedMemoryOrDrives = selectedComponents.some(needsBoardCapacity);
  useEffect(() => {
    setQuantityError("");
    if (!quantityRequest.candidateIds.length && !hasSelectedMemoryOrDrives) return;
    const controller = new AbortController();
    fetchQuantityLimits(quantityRequest.componentIds, quantityRequest.candidateIds, controller.signal)
      .then(values => { if (!controller.signal.aborted) setQuantityLimits({ request: quantityRequest, values }); })
      .catch(() => { if (!controller.signal.aborted) setQuantityError('Не удалось загрузить доступное количество памяти и накопителей.'); });
    return () => controller.abort();
  }, [quantityRequest, hasSelectedMemoryOrDrives]);

  function quantityLimit(item: ComponentItem) {
    if (!needsBoardCapacity(item)) return 10;
    return quantityLimits?.request === quantityRequest ? quantityLimits.values[item.id] ?? 0 : 0;
  }

  function quantityHint(item: ComponentItem) {
    if (!needsBoardCapacity(item)) return "Увеличить количество";
    if (quantityLimits?.request !== quantityRequest) return quantityError || "Определяется доступное количество";
    const max = quantityLimit(item);
    if (item.category === "storage") return "Кнопка учитывает общее число разъёмов M.2 и SATA. Совместимость проверяется в сборке.";
    if (max > 0) return `По лимиту каталога можно выбрать до ${max} шт. этой модели. Слоты выбранной платы проверяются в сборке.`;
    return "Этот комплект превысит максимальное число модулей памяти по каталогу.";
  }

  function buildQuantity(item: ComponentItem, count: number) {
    if (!needsBoardCapacity(item)) return <output>×{count}</output>;
    const hasBoard = selectedComponents.some(part => part.category === "motherboard");
    const checked = compatibility?.selection === selectedComponents ? compatibility : null;
    const drive = checked?.driveLimits?.[item.id];
    const ramMax = checked?.ramLimits?.[item.id];
    const max = hasBoard ? ramMax ?? drive?.max : quantityLimits?.request === quantityRequest ? quantityLimit(item) : undefined;
    const hint = ramMax !== undefined
      ? `С учётом других модулей на выбранной плате помещается до ${ramMax} шт. этой модели.`
      : drive ? `Для этой модели доступно разъёмов ${drive.connector} с учётом других накопителей — ${drive.max}.`
      : quantityHint(item);
    return <output className={max !== undefined && count > max ? "quantity-exceeded" : undefined} title={hint}>{count} / {max ?? "…"}</output>;
  }
  const [replacementSuggestion, setReplacementSuggestion] = useState<ReplacementSuggestion | null>(null);
  const [replacementLoadingFor, setReplacementLoadingFor] = useState<string | null>(null);
  const catalogSyncRef = useRef<() => void>(() => undefined);
  const selectedComponentsSyncRef = useRef<() => void>(() => undefined);
  const configurationsSyncRef = useRef<() => void>(() => undefined);
  const profileSyncRef = useRef<() => void>(() => undefined);
  const administrationSyncRef = useRef<() => void>(() => undefined);
  const [configurationName, setConfigurationName] = useState("Моя сборка");
  const [savedConfigurations, setSavedConfigurations] = useState<
    SavedConfiguration[]
  >([]);
  const [comparisonIds, setComparisonIds] = useState<string[]>([]);
  const [adminUsers, setAdminUsers] = useState<AdminUser[]>([]);
  const [adminConfigurations, setAdminConfigurations] = useState<
    AdminConfiguration[]
  >([]);
  const [adminPageOpen, setAdminPageOpen] = useState(false);
  const [adminConfigurationOwnerId, setAdminConfigurationOwnerId] = useState<string | null>(null);
  const [adminUserSearch, setAdminUserSearch] = useState("");
  const [adminCategories, setAdminCategories] = useState<Category[]>([]);
  const [categoryEditor, setCategoryEditor] = useState<{ category: Category | null; name: string; slug: string; description: string; error?: string } | null>(null);
  const [adminError, setAdminError] = useState("");
  const [
    pendingConfigurationConfirmation,
    setPendingConfigurationConfirmation,
  ] = useState<{
    action: "delete" | "replace" | "clear";
    configuration?: SavedConfiguration;
  } | null>(null);
  const [configurationMessage, setConfigurationMessage] = useState("");
  const [configurationBusy, setConfigurationBusy] = useState(false);
  const [openDbImportBusy, setOpenDbImportBusy] = useState(false);
  const [catalogImportSource, setCatalogImportSource] = useState<'opendb' | 'onliner' | 'specifications'>('onliner');
  const [catalogEnrichmentBusy, setCatalogEnrichmentBusy] = useState(false);
  const [onlinerProgress, setOnlinerProgress] = useState<{ processed: number; total: number; inserted?: number; updatedPrices: number; skipped: number; failed: number; stage?: string; estimatedRemainingSeconds?: number; addedImages?: number; notFound?: number; accessDenied?: number; noPartNumber?: number; noImages?: number; unchanged?: number; lastMessage?: string } | null>(null);
  const importTimingRef = useRef<{ stage: string; startedAt: number } | null>(null);
  const importObservedRunningRef = useRef(false);
  const catalogRequestRef = useRef(0);
  const [importMessage, setImportMessage] = useState("");
  const [catalogDataImportOpen, setCatalogDataImportOpen] = useState(false);
  const [catalogDataSource, setCatalogDataSource] = useState("");
  const [catalogDataFile, setCatalogDataFile] = useState<File | null>(null);
  const [catalogDataBusy, setCatalogDataBusy] = useState(false);
  const [catalogDataError, setCatalogDataError] = useState("");
  const [catalogImportMenuOpen, setCatalogImportMenuOpen] = useState(false);
  const [activeNav, setActiveNav] = useState<
    "catalog" | "builder" | "saved-configurations"
  >("catalog");
  const navigationLockRef = useRef(false);
  const navigationTimerRef = useRef<number | null>(null);
  const profileControlRef = useRef<HTMLDivElement>(null);
  const manufacturerFilterRef = useRef<HTMLDivElement>(null);
  const catalogImportMenuRef = useRef<HTMLDivElement>(null);
  const isAdmin = authUser?.role === "ADMIN";
  const activeCategory = categories.find(
    (category) => category.id === categoryId,
  );
  const activeCharacteristicFilter = activeCategory
    ? characteristicFilters[activeCategory.slug]
    : undefined;
  const activeSpecificationFilters = activeCategory
    ? categorySpecificationFilters[activeCategory.slug] ?? []
    : [];
  const specificationFiltersToken = JSON.stringify(specificationFilters);
  const categoryComponents = useMemo(() => categoryId
    ? components.filter((item) => item.categoryId === categoryId || item.categoryEntity?.id === categoryId || item.category === activeCategory?.slug)
    : components, [components, categoryId, activeCategory?.slug]);
  const manufacturers = specificationFilterOptions.manufacturer ?? [];
  const characteristicBounds = useMemo(
    () => characteristicValues(categoryComponents, activeCharacteristicFilter),
    [categoryComponents, activeCharacteristicFilter],
  );
  const filteredComponents = useMemo(() => {
    const min = characteristicMin === "" ? -Infinity : Number(characteristicMin);
    const max = characteristicMax === "" ? Infinity : Number(characteristicMax);
    return categoryComponents.filter(item => {
      if (manufacturerFilters.length && !manufacturerFilters.includes(item.manufacturer)) return false;
      if (!activeCharacteristicFilter || (characteristicMin === "" && characteristicMax === "")) return true;
      const value = characteristicBounds.values.get(item.id);
      return value !== undefined && value >= min && value <= max;
    });
  }, [categoryComponents, manufacturerFilters, activeCharacteristicFilter, characteristicBounds, characteristicMin, characteristicMax]);
  const catalogPageCount = Math.max(
    1,
    Math.ceil(catalogTotal / catalogPageSize),
  );
  const visibleComponents = filteredComponents;

  function goToCatalogPage(page: number, scrollToTop = false) {
    const nextPage = Math.min(Math.max(Math.trunc(page), 1), catalogPageCount);
    if (nextPage === catalogPage) return;
    setCatalogPage(nextPage);
    if (scrollToTop) {
      document.getElementById("catalog-pagination-top")?.scrollIntoView({
        behavior: "smooth",
        block: "start",
      });
    }
  }

  useEffect(() => {
    const updateActiveSection = () => {
      // While smooth navigation is in progress, keep the clicked item active.
      // Otherwise intermediate section positions can flicker the active class.
      if (navigationLockRef.current) return;
      // Determine the active link from section start positions rather than their
      // heights: the build list is an inner scrollable element inside the builder.
      const marker = window.scrollY + 110;
      const topOf = (id: string) => {
        const element = document.getElementById(id);
        return element
          ? element.getBoundingClientRect().top + window.scrollY
          : Number.POSITIVE_INFINITY;
      };
      const builderTop = topOf("builder");
      const savedConfigurationsTop = topOf("saved-configurations");
      if (marker >= savedConfigurationsTop - 40)
        setActiveNav("saved-configurations");
      else if (marker >= builderTop - 40) setActiveNav("builder");
      else setActiveNav("catalog");
    };
    window.addEventListener("scroll", updateActiveSection, { passive: true });
    window.addEventListener("hashchange", updateActiveSection);
    updateActiveSection();
    return () => {
      window.removeEventListener("scroll", updateActiveSection);
      window.removeEventListener("hashchange", updateActiveSection);
      if (navigationTimerRef.current !== null)
        window.clearTimeout(navigationTimerRef.current);
    };
  }, []);

  function navigateToSection(
    event: MouseEvent<HTMLAnchorElement>,
    sectionId: "catalog" | "builder" | "saved-configurations",
  ) {
    event.preventDefault();
    setActiveNav(sectionId);
    navigationLockRef.current = true;
    if (navigationTimerRef.current !== null)
      window.clearTimeout(navigationTimerRef.current);
    const scrollToTarget = () => {
      const target = document.getElementById(sectionId);
      if (!target) return;
      window.history.replaceState(null, "", `#${sectionId}`);
      window.scrollTo({ top: Math.max(0, target.getBoundingClientRect().top + window.scrollY - 24), behavior: "smooth" });
    };
    // Admin mode hides regular sections. Reveal the requested section before
    // measuring it, otherwise navigation has no visible target.
    if (adminPageOpen) {
      setAdminPageOpen(false);
      window.requestAnimationFrame(() => window.requestAnimationFrame(scrollToTarget));
    } else scrollToTarget();
    // Release the lock after the smooth-scroll animation has settled.
    navigationTimerRef.current = window.setTimeout(() => {
      navigationLockRef.current = false;
      navigationTimerRef.current = null;
    }, 900);
  }

  function authHeaders(json = false): HeadersInit {
    return {
      ...(json ? { "Content-Type": "application/json" } : {}),
      ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
    };
  }

  async function submitAuth(event: FormEvent) {
    event.preventDefault();
    setAuthError("");
    const email = authEmail.trim().toLowerCase();
    if (!email) {
      setAuthError("Введите адрес электронной почты.");
      return;
    }
    if (!emailPattern.test(email) || email.length > 254) {
      setAuthError("Укажите корректный адрес электронной почты, например name@example.com.");
      return;
    }
    if (!authPassword) {
      setAuthError("Введите пароль.");
      return;
    }
    if (authPassword.length > 72) {
      setAuthError("Пароль не может быть длиннее 72 символов.");
      return;
    }
    if (authMode === "register" && !authPassword.trim()) {
      setAuthError("Пароль не может состоять только из пробелов.");
      return;
    }
    if (authMode === "register" && authPassword.length < 8) {
      setAuthError("Для регистрации пароль должен содержать не менее 8 символов.");
      return;
    }
    setAuthEmail(email);
    try {
      const response = await fetch(
        `/api/v1/auth/${authMode === "login" ? "login" : "register"}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(
            authMode === "login"
              ? { email, password: authPassword }
              : {
                  email,
                  password: authPassword,
                },
          ),
        },
      );
      const body = await response.json().catch(() => null);
      if (!response.ok)
        throw new Error(
          Array.isArray(body?.message)
            ? body.message.join(", ")
            : body?.message ||
                `Не удалось выполнить ${authMode === "login" ? "вход" : "регистрацию"} (HTTP ${response.status})`,
        );
      if (!body?.accessToken || !body?.user)
        throw new Error(
          "Сервер вернул некорректный ответ. Проверьте журнал API.",
        );
      saveSession(body.accessToken, body.user);
      setAuthModalOpen(false);
      setAuthPassword("");
    } catch (e) {
      setAuthError(e instanceof Error ? e.message : "Ошибка авторизации");
    }
  }

  function saveSession(token: string, user: AuthUser) {
    setAuthToken(token);
    setAuthUser(user);
    localStorage.setItem("pc-configurator-token", token);
    localStorage.setItem("pc-configurator-user", JSON.stringify(user));
  }

  function openProfile() {
    if (!authUser) return;
    setProfileEmail(authUser.email);
    setProfileDisplayName(authUser.displayName || "");
    setProfileAvatarUrl(authUser.avatarUrl);
    setProfileCurrentPassword("");
    setProfileNewPassword("");
    setProfileError("");
    setProfileMenuOpen(false);
    setProfileModalOpen(true);
  }

  async function selectProfileAvatar(file: File | null) {
    if (!file) return;
    if (!file.size || !file.type.startsWith("image/")) {
      setProfileError("Выберите файл изображения.");
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      setProfileError("Размер изображения не должен превышать 2 МБ.");
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => setProfileError("Не удалось прочитать файл.");
    reader.onload = async () => {
      const url = reader.result;
      if (typeof url !== "string") return setProfileError("Не удалось прочитать файл.");
      const preview = new Image();
      preview.src = url;
      try {
        await preview.decode();
        setProfileAvatarUrl(url);
        setProfileError("");
      } catch {
        setProfileError("Не удалось открыть изображение. Проверьте формат файла.");
      }
    };
    reader.readAsDataURL(file);
  }

  async function submitProfile(event: FormEvent) {
    event.preventDefault();
    setProfileError("");
    const displayName = profileDisplayName.trim();
    const email = profileEmail.trim().toLowerCase();
    const nameChanged = displayName !== (authUser?.displayName ?? "");
    if (nameChanged && displayName.length < 2) return setProfileError("Имя должно содержать не менее двух символов.");
    if (!emailPattern.test(email)) return setProfileError("Укажите корректный адрес электронной почты.");
    if (profileNewPassword && !profileNewPassword.trim()) return setProfileError("Новый пароль не может состоять только из пробелов.");
    if ((email !== authUser?.email || profileNewPassword) && !profileCurrentPassword) {
      return setProfileError("Для смены почты или пароля введите текущий пароль.");
    }
    setProfileBusy(true);
    try {
      const response = await fetch("/api/v1/auth/me", {
        method: "PATCH",
        headers: authHeaders(true),
        body: JSON.stringify({
          displayName: nameChanged ? displayName : undefined,
          email,
          currentPassword: profileCurrentPassword || undefined,
          newPassword: profileNewPassword || undefined,
          avatarUrl: profileAvatarUrl === authUser?.avatarUrl ? undefined : profileAvatarUrl,
        }),
      });
      const body = await response.json().catch(() => null);
      if (!response.ok)
        throw new Error(
          Array.isArray(body?.message)
            ? body.message.join(", ")
            : body?.message || "Не удалось обновить профиль.",
        );
      if (!body?.accessToken || !body?.user)
        throw new Error("Сервер вернул некорректный ответ.");
      saveSession(body.accessToken, body.user as AuthUser);
      setProfileModalOpen(false);
    } catch (e) {
      setProfileError(
        e instanceof Error ? e.message : "Не удалось обновить профиль.",
      );
    } finally {
      setProfileBusy(false);
    }
  }

  function logout() {
    setAuthToken("");
    setAuthUser(null);
    setSavedConfigurations([]);
    localStorage.removeItem("pc-configurator-token");
    localStorage.removeItem("pc-configurator-user");
    setModalOpen(false);
  }

  async function loadSavedConfigurations() {
    if (!authToken) {
      setSavedConfigurations([]);
      return;
    }
    try {
      const response = await fetch("/api/v1/configurations", {
        headers: authHeaders(),
      });
      if (!response.ok)
        throw new Error("Не удалось загрузить сохранённые конфигурации");
      setSavedConfigurations((await response.json()) as SavedConfiguration[]);
    } catch (e) {
      setConfigurationMessage(
        e instanceof Error ? e.message : "Ошибка загрузки конфигураций",
      );
    }
  }

  useEffect(() => {
    void loadSavedConfigurations();
  }, [authToken]);

  const loadAdministration = async () => {
    if (!authToken || !isAdmin) return;
    try {
      setAdminError("");
      const [usersResponse, configurationsResponse, categoriesResponse] =
        await Promise.all([
          fetch("/api/v1/admin/users", { headers: authHeaders() }),
          fetch("/api/v1/admin/configurations", { headers: authHeaders() }),
          fetch("/api/v1/admin/categories", { headers: authHeaders() }),
        ]);
      if (
        !usersResponse.ok ||
        !configurationsResponse.ok ||
        !categoriesResponse.ok
      )
        throw new Error("Не удалось загрузить административные данные");
      setAdminUsers((await usersResponse.json()) as AdminUser[]);
      setAdminConfigurations(
        (await configurationsResponse.json()) as AdminConfiguration[],
      );
      const categories = (await categoriesResponse.json()) as Category[];
      setAdminCategories(categories);
      setCategories(categories);
    } catch (e) {
      setAdminError(
        e instanceof Error
          ? e.message
          : "Не удалось загрузить административные данные",
      );
    }
  };

  useEffect(() => {
    void loadAdministration();
  }, [authToken, isAdmin]);

  async function updateUserRole(id: string, role: "USER" | "ADMIN") {
    try {
      const response = await fetch(`/api/v1/admin/users/${id}/role`, {
        method: "PATCH",
        headers: authHeaders(true),
        body: JSON.stringify({ role }),
      });
      if (!response.ok) {
        const body = await response.json().catch(() => null);
        throw new Error(body?.message || "Не удалось изменить роль");
      }
      await loadAdministration();
    } catch (e) {
      setAdminError(
        e instanceof Error ? e.message : "Не удалось изменить роль",
      );
    }
  }

  async function deleteCategory(category: Category) {
    try {
      const response = await fetch(`/api/v1/admin/categories/${category.id}`, {
        method: "DELETE",
        headers: authHeaders(),
      });
      if (!response.ok) {
        const body = await response.json().catch(() => null);
        throw new Error(body?.message || "Не удалось изменить справочник");
      }
      await loadAdministration();
    } catch (e) {
      setAdminError(
        e instanceof Error ? e.message : "Не удалось изменить справочник",
      );
    }
  }

  async function moveCategory(id: string, direction: -1 | 1) {
    const index = adminCategories.findIndex((category) => category.id === id);
    const next = index + direction;
    if (next < 0 || next >= adminCategories.length) return;
    const ordered = [...adminCategories]; [ordered[index], ordered[next]] = [ordered[next], ordered[index]];
    setAdminCategories(ordered);
    const response = await fetch('/api/v1/admin/categories/order', { method: 'PATCH', headers: authHeaders(true), body: JSON.stringify({ ids: ordered.map((category) => category.id) }) });
    if (!response.ok) { setAdminError('Не удалось изменить порядок категорий'); await loadAdministration(); return; }
    const updated = await response.json() as Category[]; setAdminCategories(updated); setCategories(updated);
  }

  async function saveCategoryEditor(event: FormEvent) {
    event.preventDefault();
    if (!categoryEditor) return;
    const { category } = categoryEditor;
    const name = categoryEditor.name.trim();
    const slug = categoryEditor.slug.trim().toLowerCase();
    const description = categoryEditor.description.trim();
    const fail = (error: string) => setCategoryEditor(current => current && { ...current, error });
    if (name.length < 2) return fail("Введите название длиной от 2 до 100 символов.");
    if (!category && (slug.length < 2 || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug))) {
      return fail("Для кода используйте от 2 до 40 латинских букв и цифр. Между словами можно ставить дефис.");
    }
    try {
      const response = await fetch(category ? '/api/v1/admin/categories/' + category.id : '/api/v1/admin/categories', {
        method: category ? 'PATCH' : 'POST',
        headers: authHeaders(true),
        body: JSON.stringify(category ? { name, description } : { name, slug, description }),
      });
      if (!response.ok) {
        const body = await response.json().catch(() => null);
        return fail(Array.isArray(body?.message) ? body.message.join(" ") : body?.message || "Не удалось сохранить категорию.");
      }
      setCategoryEditor(null);
      await loadAdministration();
    } catch {
      fail("Не удалось подключиться к серверу.");
    }
  }

  useEffect(() => {
    if (!configurationMessage) return;
    const timeoutId = window.setTimeout(
      () => setConfigurationMessage(""),
      4500,
    );
    return () => window.clearTimeout(timeoutId);
  }, [configurationMessage]);

  useEffect(() => {
    if (!importMessage) return;
    const timeoutId = window.setTimeout(() => setImportMessage(""), 6000);
    return () => window.clearTimeout(timeoutId);
  }, [importMessage]);

  useEffect(() => {
    if (!catalogEnrichmentBusy && !openDbImportBusy) return;
    const updateProgress = async () => {
      const headers = authHeaders();
      const url = openDbImportBusy ? (catalogImportSource === 'onliner' ? '/api/v1/components/import/onliner-catalog/status' : catalogImportSource === 'specifications' ? '/api/v1/components/import/specifications-enrichment/status' : '/api/v1/components/import/opendb/status') : '/api/v1/components/import/catalog-enrichment/status';
      const value = await fetch(url, { headers }).then((response) => response.ok ? response.json() : null).catch(() => null);
      if (!value) return;

      if (value.running) importObservedRunningRef.current = true;
      if (!value.running && importObservedRunningRef.current) {
        if (openDbImportBusy) setOpenDbImportBusy(false);
        else setCatalogEnrichmentBusy(false);
      }

      const stage = value.stage ?? (openDbImportBusy ? catalogImportSource : 'onliner');
      const now = Date.now();
      if (!importTimingRef.current || importTimingRef.current.stage !== stage || value.processed === 0) {
        importTimingRef.current = { stage, startedAt: now };
      }
      const elapsedSeconds = (now - importTimingRef.current.startedAt) / 1000;
      const estimatedRemainingSeconds = value.processed > 0 && elapsedSeconds >= 1
        ? Math.max(0, (value.total - value.processed) / (value.processed / elapsedSeconds))
        : undefined;
      setOnlinerProgress({ ...value, processed: value.processed, total: value.total, updatedPrices: value.updatedPrices ?? value.updated ?? 0, skipped: value.skipped, failed: value.failed ?? 0, stage: value.stage, estimatedRemainingSeconds });
    };
    void updateProgress();
    const timer = window.setInterval(() => void updateProgress(), 700);
    return () => window.clearInterval(timer);
  }, [catalogEnrichmentBusy, openDbImportBusy, catalogImportSource, authToken]);

  useEffect(() => {
    if (!authToken || !isAdmin) return;
    let mounted = true;
    void (async () => {
      const headers = authHeaders();
      const readStatus = (url: string) => fetch(url, { headers }).then((response) => response.ok ? response.json() : null).catch(() => null);
      const [onlinerImport, specificationsEnrichment, enrichment] = await Promise.all([
        readStatus('/api/v1/components/import/onliner-catalog/status'),
        readStatus('/api/v1/components/import/specifications-enrichment/status'),
        readStatus('/api/v1/components/import/catalog-enrichment/status'),
      ]);
      if (!mounted) return;
      if (onlinerImport?.running) {
        importObservedRunningRef.current = true;
        setCatalogImportSource('onliner');
        setOnlinerProgress({ processed: onlinerImport.processed, total: onlinerImport.total, inserted: onlinerImport.inserted ?? 0, updatedPrices: onlinerImport.updatedPrices ?? onlinerImport.updated ?? 0, skipped: onlinerImport.skipped, failed: onlinerImport.failed ?? 0, stage: 'onliner-catalog' });
        setOpenDbImportBusy(true);
        return;
      }
      if (specificationsEnrichment?.running) {
        importObservedRunningRef.current = true;
        setCatalogImportSource('specifications');
        setOnlinerProgress({ ...specificationsEnrichment, processed: specificationsEnrichment.processed, total: specificationsEnrichment.total, updatedPrices: specificationsEnrichment.updatedPrices ?? specificationsEnrichment.updated ?? 0, skipped: specificationsEnrichment.skipped, failed: specificationsEnrichment.failed ?? 0, stage: specificationsEnrichment.stage });
        setOpenDbImportBusy(true);
        return;
      }
      if (!enrichment?.running) return;
      importObservedRunningRef.current = true;
      setOnlinerProgress({ ...enrichment, processed: enrichment.processed, total: enrichment.total, updatedPrices: enrichment.updatedPrices ?? enrichment.updated ?? 0, skipped: enrichment.skipped, failed: enrichment.failed ?? 0, stage: enrichment.stage });
      setCatalogEnrichmentBusy(true);
    })();
    return () => { mounted = false; };
  }, [authToken, isAdmin]);

  useEffect(() => {
    setCharacteristicMin("");
    setCharacteristicMax("");
    setManufacturerFilters([]);
    setSpecificationFilters({});
    setManufacturerMenuOpen(false);
  }, [categoryId]);

  useEffect(() => {
    if (!categoryId) {
      setSpecificationFilterOptions({});
      return;
    }
    let active = true;
    void fetch(`/api/v1/components/filter-options?categoryId=${encodeURIComponent(categoryId)}`)
      .then((response) => (response.ok ? response.json() : {}))
      .then((options) => { if (active) setSpecificationFilterOptions(options as Record<string, string[]>); })
      .catch(() => { if (active) setSpecificationFilterOptions({}); });
    return () => { active = false; };
  }, [categoryId]);

  useEffect(() => {
    setCatalogPage(1);
  }, [search, categoryId, characteristicMin, characteristicMax, manufacturerFilters, specificationFiltersToken, catalogSort, minPrice, maxPrice]);

  useEffect(() => {
    if (catalogPage > catalogPageCount) setCatalogPage(catalogPageCount);
  }, [catalogPage, catalogPageCount]);

  useEffect(() => {
    if (!selectedComponents.length) {
      setCompatibility(null);
      setCompatibilityError("");
      return;
    }
    let active = true;
    const check = async () => {
      try {
        setCompatibilityError("");
        const response = await fetch("/api/v1/components/compatibility", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            componentIds: selectedComponents.map((item) => item.id),
          }),
        });
        const body = await response.json().catch(() => null);
        if (!response.ok)
          throw new Error(
            Array.isArray(body?.message)
              ? body.message.join(", ")
              : body?.message || "Не удалось проверить совместимость.",
          );
        if (active) setCompatibility({ ...body, selection: selectedComponents });
      } catch (e) {
        if (active) {
          setCompatibility(null);
          setCompatibilityError(
            e instanceof Error
              ? e.message
              : "Не удалось проверить совместимость.",
          );
        }
      }
    };
    void check();
    return () => {
      active = false;
    };
  }, [selectedComponents]);

  async function toggleSelectedComponent(item: ComponentItem) {
    const removing = selectedComponents.some(component => component.id === item.id);
    const next = removing ? selectedComponents.filter(component => component.id !== item.id) : [...selectedComponents, item];
    if (!removing && (item.category === "motherboard" || item.category === "case")) {
      if (selectedComponents.some(component => component.category === item.category)) {
        const message = item.category === "motherboard"
          ? "Сначала уберите из сборки уже выбранную материнскую плату."
          : "Сначала уберите из сборки уже выбранный корпус.";
        setQuantityError(message);
        setConfigurationMessage(message);
        return;
      }
      if (item.category === "motherboard" && !await quantitiesFit(next)) return;
    }
    setSelectedComponents(current => current === selectedComponents ? next : current);
    setConfigurationMessage("");
  }

  async function loadReplacementSuggestions(targetComponentId: string, rule: string) {
    setReplacementLoadingFor(targetComponentId);
    setReplacementSuggestion(null);
    try {
      const response = await fetch('/api/v1/components/compatibility/recommendations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ componentIds: selectedComponents.map((item) => item.id), targetComponentId, rule }),
      });
      const body = await response.json().catch(() => null);
      if (!response.ok) throw new Error(body?.message || 'Не удалось подобрать замену.');
      setReplacementSuggestion({ ...(body as Omit<ReplacementSuggestion, 'rule'>), rule });
    } catch (error) {
      setCompatibilityError(error instanceof Error ? error.message : 'Не удалось подобрать замену.');
    } finally {
      setReplacementLoadingFor(null);
    }
  }

  async function quantitiesFit(next: ComponentItem[]) {
    if (!next.some(needsBoardCapacity)) return true;
    let message: string;
    try {
      const limits = await fetchQuantityLimits(next.map(item => item.id), []);
      const excess = next.find(item => needsBoardCapacity(item) && next.filter(other => other.id === item.id).length > limits[item.id]);
      if (!excess) return true;
      message = limits[excess.id] === 0
        ? `При таком выборе для «${excess.model}» нет подходящего места. Уберите эту модель или выберите другую комплектующую.`
        : `При таком выборе для «${excess.model}» доступно до ${limits[excess.id]} шт. Уменьшите количество или выберите другую комплектующую.`;
    } catch {
      message = "Не удалось проверить доступное количество комплектующих.";
    }
    setQuantityError(message);
    setConfigurationMessage(message);
    return false;
  }

  async function applyReplacement(targetComponentId: string, replacement: ComponentItem) {
    const next = selectedComponents.map(item => item.id === targetComponentId ? replacement : item);
    if (!await quantitiesFit(next)) return;
    setSelectedComponents(current => current === selectedComponents ? next : current);
    setReplacementSuggestion(null);
    setConfigurationMessage(`Компонент заменён на «${replacement.manufacturer} ${replacement.model}».`);
  }

  function replacementTargets(rule: string) {
    const categoryByRule: Record<string, string[]> = {
      'cpu-motherboard': ['cpu', 'motherboard'], memory: ['ram', 'motherboard'],
      // Replacing a model preserves its quantity. Offer a board or a quantity change.
      'memory-slots': ['motherboard'], 'memory-capacity': ['motherboard'],
      'storage-m2': ['motherboard'], 'storage-sata': ['motherboard'],
      'gpu-pcie': ['gpu', 'motherboard'], 'case-motherboard': ['case', 'motherboard'],
      'psu-case': ['psu', 'case'], 'psu-case-length': ['psu', 'case'],
      'gpu-case': ['gpu', 'case'], 'cooler-case': ['cooling', 'case'],
      'cpu-cooler': ['cooling', 'cpu'], 'cpu-cooler-tdp': ['cooling', 'cpu'],
      'aio-case': ['cooling', 'case'], power: ['psu'],
      'gpu-power-connectors': ['psu'], 'gpu-recommended-power': ['psu'],
      'storage-case-bays': ['storage', 'case'],
    };
    const concreteId = rule.match(/^(?:ram-form-factor|storage-pcie|storage-interface)-(.+)$/)?.[1];
    const categories = concreteId ? [rule.startsWith('ram-') ? 'ram' : 'storage'] : categoryByRule[rule] ?? [];
    return [...new Map(selectedComponents
      .filter((item) => concreteId ? item.id === concreteId : categories.includes(item.categoryEntity?.slug ?? item.category))
      .map((item) => [item.id, item])).values()];
  }

  function replacementCategoryLabel(item: ComponentItem) {
    const labels: Record<string, string> = { cpu: 'процессор', motherboard: 'материнскую плату', ram: 'оперативную память', gpu: 'видеокарту', case: 'корпус', psu: 'блок питания', cooling: 'охлаждение', storage: 'накопитель' };
    return item.categoryEntity?.name ?? labels[item.categoryEntity?.slug ?? item.category] ?? 'компонент';
  }

  function quantityReductions(finding: CompatibilityFinding) {
    if (compatibility?.selection !== selectedComponents) return [];
    let limits: Record<string, number>;
    if (finding.rule === 'memory-slots') {
      limits = compatibility.ramLimits;
    } else if (finding.rule === 'memory-capacity') {
      limits = compatibility.ramCapacityLimits;
    } else if (finding.rule === 'storage-m2' || finding.rule === 'storage-sata') {
      const connector = finding.rule === 'storage-m2' ? 'M.2' : 'SATA';
      limits = Object.fromEntries(Object.entries(compatibility.driveLimits)
        .filter(([, limit]) => limit.connector === connector)
        .map(([id, limit]) => [id, limit.max]));
    } else {
      return [];
    }

    const reductions: { item: ComponentItem; nextQuantity: number }[] = [];
    for (const [id, nextQuantity] of Object.entries(limits)) {
      const copies = selectedComponents.filter(item => item.id === id);
      if (copies.length > nextQuantity) reductions.push({ item: copies[0], nextQuantity });
    }
    return reductions;
  }

  function clearCurrentBuild() {
    if (!selectedComponents.length) return;
    setPendingConfigurationConfirmation({ action: 'clear' });
  }

  function setComponentQuantity(item: ComponentItem, quantity: number) {
    const nextQuantity = Math.max(0, Math.floor(quantity));
    setSelectedComponents((current) => {
      const withoutItem = current.filter(
        (component) => component.id !== item.id,
      );
      if (nextQuantity > current.length - withoutItem.length &&
          (current !== selectedComponents || nextQuantity > quantityLimit(item))) return current;
      return nextQuantity
        ? [...withoutItem, ...Array.from({ length: nextQuantity }, () => item)]
        : withoutItem;
    });
    setConfigurationMessage("");
  }

  async function saveConfiguration(existingOverride?: SavedConfiguration) {
    if (!authToken || !authUser) {
      setAuthMode("login");
      setAuthError("Войди или зарегистрируйся, чтобы сохранить сборку.");
      setAuthModalOpen(true);
      return;
    }
    if (!selectedComponents.length) {
      setConfigurationMessage(
        "Сначала добавь в сборку хотя бы одну комплектующую.",
      );
      return;
    }
    if (!configurationName.trim()) {
      setConfigurationMessage("Укажи название конфигурации.");
      return;
    }
    const normalizedName = configurationName.trim().toLocaleLowerCase("ru-RU");
    const existing =
      existingOverride ??
      savedConfigurations.find(
        (item) =>
          item.name.trim().toLocaleLowerCase("ru-RU") === normalizedName,
      );
    if (existing && !existingOverride) {
      setPendingConfigurationConfirmation({
        action: "replace",
        configuration: existing,
      });
      return;
    }
    setConfigurationBusy(true);
    setConfigurationMessage("");
    try {
      const payload = JSON.stringify({
        name: configurationName.trim(),
        componentIds: selectedComponents.map((item) => item.id),
      });
      const response = await fetch(
        existing
          ? `/api/v1/configurations/${existing.id}`
          : "/api/v1/configurations",
        {
          method: existing ? "PATCH" : "POST",
          headers: authHeaders(true),
          body: payload,
        },
      );
      const body = await response.json().catch(() => null);
      if (!response.ok)
        throw new Error(
          Array.isArray(body?.message)
            ? body.message.join(", ")
            : body?.message || "Не удалось сохранить конфигурацию",
        );
      setSavedConfigurations((current) =>
        existing
          ? [
              body as SavedConfiguration,
              ...current.filter((item) => item.id !== existing.id),
            ]
          : [body as SavedConfiguration, ...current],
      );
      setConfigurationMessage(
        existing
          ? `Сборка «${existing.name}» обновлена.`
          : "Конфигурация сохранена в аккаунте.",
      );
      // A saved configuration is now persisted independently; clear the
      // builder so the next selection starts a new build.
      setSelectedComponents([]);
      setCompatibility(null);
      setCompatibilityError("");
      setConfigurationName("Моя сборка");
    } catch (e) {
      setConfigurationMessage(
        e instanceof Error ? e.message : "Ошибка сохранения конфигурации",
      );
    } finally {
      setConfigurationBusy(false);
    }
  }

  async function deleteSavedConfiguration(id: string) {
    setConfigurationBusy(true);
    setConfigurationMessage("");
    try {
      const response = await fetch(`/api/v1/configurations/${id}`, {
        method: "DELETE",
        headers: authHeaders(),
      });
      if (!response.ok) throw new Error("Не удалось удалить конфигурацию");
      const deleted = savedConfigurations.find((item) => item.id === id);
      setSavedConfigurations((current) =>
        current.filter((item) => item.id !== id),
      );
      setPendingConfigurationConfirmation(null);
      setConfigurationMessage(
        deleted ? `Сборка «${deleted.name}» удалена.` : "Сборка удалена.",
      );
    } catch (e) {
      setPendingConfigurationConfirmation(null);
      setConfigurationMessage(
        e instanceof Error ? e.message : "Ошибка удаления конфигурации",
      );
    } finally {
      setConfigurationBusy(false);
    }
  }

  function confirmPendingConfigurationAction() {
    if (!pendingConfigurationConfirmation || configurationBusy) return;
    const pending = pendingConfigurationConfirmation;
    if (pending.action === "delete" && pending.configuration) {
      void deleteSavedConfiguration(pending.configuration.id);
    } else if (pending.action === "clear") {
      setSelectedComponents([]);
      setCompatibility(null);
      setCompatibilityError("");
      setConfigurationMessage("");
      setPendingConfigurationConfirmation(null);
    } else if (pending.configuration) {
      setPendingConfigurationConfirmation(null);
      void saveConfiguration(pending.configuration);
    }
  }

  function loadConfigurationIntoBuilder(configuration: SavedConfiguration) {
    setSelectedComponents(configuration.components);
    setConfigurationName(configuration.name);
    setConfigurationMessage(
      `Загружена сборка «${configuration.name}» в текущий редактор.`,
    );
    window.requestAnimationFrame(() => {
      document
        .getElementById("builder")
        ?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  }

  async function enrichSpecifications() {
    if (!authToken || !isAdmin) return;
    if (
      !window.confirm(
        "Дополнить характеристики из BuildCores OpenDB и Open Icecat? Уже сохранённые характеристики, цены и изображения не будут изменены.",
      )
    )
      return;
    setCatalogImportSource('specifications');
    setOnlinerProgress({ processed: 0, total: 0, updatedPrices: 0, skipped: 0, failed: 0, stage: 'opendb' });
    importObservedRunningRef.current = false;
    setOpenDbImportBusy(true);
    setError("");
    setImportMessage("");
    try {
      const response = await fetch("/api/v1/components/import/specifications-enrichment", {
        method: "POST",
        headers: authHeaders(true),
      });
      const body = await response.json().catch(() => null);
      if (!response.ok)
        throw new Error(
          Array.isArray(body?.message)
            ? body.message.join(", ")
            : body?.message || `Импорт не выполнен (HTTP ${response.status})`,
        );
      await loadCategories();
      await loadComponents();
      setImportMessage(
        `Найдено артикулов Onliner: ${body.onlinerPartNumbers?.updated ?? 0}; добавлено характеристик OpenDB: ${body.openDb?.updated ?? 0}; Open Icecat: ${body.icecat?.updated ?? 0}. Существующие характеристики, цены и изображения не изменены.`,
      );
      document
        .getElementById("catalog")
        ?.scrollIntoView({ behavior: "smooth", block: "start" });
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Не удалось дополнить характеристики",
      );
    } finally {
      setOpenDbImportBusy(false);
    }
  }

  async function importOnlinerCatalog() {
    if (!authToken || !isAdmin) return;
    if (!window.confirm('Импортировать актуальные товары Onliner с ценами и всеми доступными изображениями?')) return;
    setCatalogImportSource('onliner');
    setOnlinerProgress({ processed: 0, total: 0, updatedPrices: 0, skipped: 0, failed: 0, stage: 'onliner-catalog' });
    setOpenDbImportBusy(true);
    setError('');
    setImportMessage('');
    try {
      const response = await fetch('/api/v1/components/import/onliner-catalog', { method: 'POST', headers: authHeaders(true) });
      const body = await response.json().catch(() => null);
      if (!response.ok) throw new Error(body?.message || `Импорт не выполнен (HTTP ${response.status})`);
      await loadCategories();
      await loadComponents();
      setImportMessage(`Onliner: добавлено ${body.inserted ?? 0}, обновлено ${body.updated ?? 0}, пропущено ${body.skipped ?? 0}, ошибок ${body.failed ?? 0}. Галереи загружены одновременно с каталогом.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Не удалось импортировать каталог Onliner.');
    } finally {
      setOpenDbImportBusy(false);
    }
  }

  async function enrichCatalog() {
    setOnlinerProgress({ processed: 0, total: 0, updatedPrices: 0, skipped: 0, failed: 0, stage: 'icecat' });
    if (!authToken || !isAdmin) return;
    if (
      !window.confirm(
        "Добавить изображения Open Icecat только товарам без единого фото? Товары с уже сохранёнными изображениями не будут изменены.",
      )
    )
      return;
    importObservedRunningRef.current = false;
    setCatalogEnrichmentBusy(true);
    setError("");
    setImportMessage("");
    try {
      const response = await fetch(
        "/api/v1/components/import/catalog-enrichment",
        { method: "POST", headers: authHeaders(true) },
      );
      const body = await response.json().catch(() => null);
      if (!response.ok)
        throw new Error(
          Array.isArray(body?.message)
            ? body.message.join(", ")
            : body?.message || "Не удалось обновить изображения Icecat.",
        );
      await loadComponents();
      const icecat = body.icecat ?? {};
      setImportMessage(body.cancelled ? 'Обновление изображений отменено. Уже сохранённые результаты оставлены.' : `Icecat: добавлены изображения для товаров: ${icecat.updated ?? 0}; найдено фото: ${icecat.imagesFound ?? 0}; не найдены: ${icecat.notFound ?? 0}; ограничены подпиской: ${icecat.accessDenied ?? 0}; без артикула: ${icecat.noPartNumber ?? 0}; без фото: ${icecat.noImages ?? 0}; ошибок: ${icecat.failed ?? 0}.${icecat.error ? ` ${icecat.error}` : ""}`);
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : "Не удалось обновить изображения Icecat.",
      );
    } finally {
      setCatalogEnrichmentBusy(false);
    }
  }

  async function cancelCatalogEnrichment() {
    if (!authToken || !catalogEnrichmentBusy) return;
    try {
      const response = await fetch('/api/v1/components/import/catalog-enrichment/cancel', { method: 'POST', headers: authHeaders(true) });
      if (!response.ok) throw new Error('Не удалось отменить обновление.');
      setImportMessage('Отмена обновления запрошена: завершается текущий запрос.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Не удалось отменить обновление.');
    }
  }

  async function cancelActiveCatalogImport() {
    if (catalogEnrichmentBusy) return cancelCatalogEnrichment();
    if (!openDbImportBusy || !authToken) return;
    try {
      const endpoint = catalogImportSource === 'specifications'
        ? '/api/v1/components/import/specifications-enrichment/cancel'
        : catalogImportSource === 'onliner'
          ? '/api/v1/components/import/onliner-catalog/cancel'
          : null;
      if (!endpoint) return;
      const response = await fetch(endpoint, { method: 'POST', headers: authHeaders(true) });
      if (!response.ok) throw new Error('Не удалось отменить импорт.');
      setImportMessage(catalogImportSource === 'specifications' ? 'Отмена дополнения характеристик запрошена: завершается текущий товар.' : 'Отмена импорта запрошена: завершается текущая страница Onliner.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Не удалось отменить импорт.');
    }
  }

  async function importCatalogData(event: FormEvent) {
    event.preventDefault();
    if (!catalogDataFile) {
      setCatalogDataError("Выберите CSV- или XLSX-файл.");
      return;
    }
    if (!/\.(csv|xlsx)$/i.test(catalogDataFile.name) || !catalogDataFile.size || catalogDataFile.size > 5 * 1024 * 1024) {
      setCatalogDataError("Выберите непустой CSV- или XLSX-файл размером до 5 МБ.");
      return;
    }
    if (!catalogDataSource.trim()) {
      setCatalogDataError("Укажите источник прайс-листа.");
      return;
    }
    setCatalogDataBusy(true);
    setCatalogDataError("");
    try {
      const formData = new FormData();
      formData.append("file", catalogDataFile);
      formData.append("source", catalogDataSource.trim());
      const response = await fetch("/api/v1/components/import/catalog-file", {
        method: "POST",
        headers: authHeaders(),
        body: formData,
      });
      const body = await response.json().catch(() => null);
      if (!response.ok)
        throw new Error(
          Array.isArray(body?.message)
            ? body.message.join(", ")
            : body?.message || "Не удалось импортировать прайс-лист.",
        );
      await loadComponents();
      await loadCategories();
      setImportMessage(
        `Прайс-лист обработан: обновлено ${body.updated}, не сопоставлено ${body.unmatched}, некорректных строк ${body.invalid}.`,
      );
      setCatalogDataImportOpen(false);
      setCatalogDataFile(null);
      setCatalogDataSource("");
    } catch (e) {
      setCatalogDataError(
        e instanceof Error
          ? e.message
          : "Не удалось обработать файл прайс-листа.",
      );
    } finally {
      setCatalogDataBusy(false);
    }
  }

  async function loadCategories() {
    const response = await fetch("/api/v1/categories");
    if (!response.ok) throw new Error("Не удалось загрузить категории");
    const data = (await response.json()) as Category[];
    setCategories(data);
    setCategoryCounts(Object.fromEntries(data.map((category) => [category.id, category.componentCount ?? 0])));
  }

  async function loadComponents() {
    const requestId = ++catalogRequestRef.current;
    if (priceRangeError) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (search.trim()) params.set("search", search.trim());
      if (categoryId) params.set("categoryId", categoryId);
      params.set("page", String(catalogPage));
      params.set("pageSize", String(catalogPageSize));
      params.set("includeSpecifications", "true");
      if (minPrice !== "") params.set("minPrice", String(decimal(minPrice)));
      if (maxPrice !== "") params.set("maxPrice", String(decimal(maxPrice)));
      const nonEmptySpecificationFilters = Object.fromEntries(
        Object.entries(specificationFilters).filter(([, value]) => value.trim()),
      );
      if (Object.keys(nonEmptySpecificationFilters).length)
        params.set("specificationFilters", JSON.stringify(nonEmptySpecificationFilters));
      if (manufacturerFilters.length)
        params.set("manufacturers", manufacturerFilters.join("|"));
      params.set("sort", catalogSort);
      const response = await fetch(`/api/v1/components?${params}`);
      if (!response.ok) {
        const { message } = await response.json().catch(() => ({}));
        if (requestId !== catalogRequestRef.current) return;
        setError(Array.isArray(message) ? message.join(" ") : message || "Не удалось загрузить каталог.");
        return;
      }
      const body = (await response.json()) as ComponentItem[] | { items: ComponentItem[]; total: number };
      if (requestId !== catalogRequestRef.current) return;
      if (Array.isArray(body)) {
        setComponents(body);
        setCatalogTotal(body.length);
      } else {
        setComponents(body.items);
        setCatalogTotal(body.total);
      }
      setError("");
      setApiStatus("online");
    } catch (e) {
      if (requestId !== catalogRequestRef.current) return;
      setError(e instanceof Error ? e.message : "Ошибка подключения к серверу");
      setApiStatus("offline");
    } finally {
      if (requestId === catalogRequestRef.current) setLoading(false);
    }
  }

  // Keep the latest closures here so a long-lived event stream always reloads
  // the currently selected page and filters rather than values from its start.
  catalogSyncRef.current = () => {
    void Promise.all([loadCategories(), loadComponents()]).catch(() => undefined);
  };
  selectedComponentsSyncRef.current = () => {
    const componentIds = [...new Set(selectedComponents.map((item) => item.id))];
    if (!componentIds.length) return;

    void Promise.allSettled(
      componentIds.map(async (id) => {
        const response = await fetch(`/api/v1/components/${id}`);
        if (!response.ok) throw new Error(`Component ${id} is unavailable`);
        return (await response.json()) as ComponentItem;
      }),
    ).then((results) => {
      const currentVersions = new Map(
        results
          .filter(
            (result): result is PromiseFulfilledResult<ComponentItem> =>
              result.status === "fulfilled",
          )
          .map((result) => [result.value.id, result.value]),
      );
      if (!currentVersions.size) return;
      setSelectedComponents((current) =>
        current.map((item) => currentVersions.get(item.id) ?? item),
      );
    });
  };
  configurationsSyncRef.current = () => { void loadSavedConfigurations(); };
  administrationSyncRef.current = () => { void loadAdministration(); };
  profileSyncRef.current = () => {
    if (!authToken) return;
    void fetch("/api/v1/auth/me", { headers: { Authorization: `Bearer ${authToken}` } })
      .then((response) => (response.ok ? response.json() as Promise<AuthUser> : null))
      .then((user) => {
        if (!user) return;
        setAuthUser(user);
        localStorage.setItem("pc-configurator-user", JSON.stringify(user));
      })
      .catch(() => undefined);
  };

  useEffect(() => {
    const stream = new EventSource("/api/v1/events");
    const onChange = (event: MessageEvent<string>) => {
      let change: RealtimeChange;
      try {
        change = JSON.parse(event.data) as RealtimeChange;
      } catch {
        return;
      }
      if (change.resource === "catalog" || change.resource === "categories") {
        catalogSyncRef.current();
        if (change.resource === "catalog") selectedComponentsSyncRef.current();
        if (change.resource === "categories" && isAdmin) administrationSyncRef.current();
        return;
      }
      if (change.resource === "configurations" && change.ownerId === authUser?.id) {
        configurationsSyncRef.current();
        return;
      }
      if (change.resource === "profile" && change.ownerId === authUser?.id) {
        profileSyncRef.current();
        return;
      }
      if (change.resource === "administration" && isAdmin) administrationSyncRef.current();
    };
    stream.addEventListener("change", onChange as EventListener);
    return () => {
      stream.removeEventListener("change", onChange as EventListener);
      stream.close();
    };
  }, [authUser?.id, isAdmin]);

  // SSE covers server data. The browser storage event additionally keeps a
  // login, logout or profile-token refresh in one tab in sync with its peers.
  useEffect(() => {
    const syncSession = (event: StorageEvent) => {
      if (event.key !== "pc-configurator-token" && event.key !== "pc-configurator-user") return;
      const token = localStorage.getItem("pc-configurator-token") ?? "";
      const rawUser = localStorage.getItem("pc-configurator-user");
      let user: AuthUser | null = null;
      try {
        user = rawUser ? (JSON.parse(rawUser) as AuthUser) : null;
      } catch {
        // A malformed value must not leave a stale session visible.
      }
      setAuthToken(token);
      setAuthUser(user);
      if (!token) setSavedConfigurations([]);
    };
    window.addEventListener("storage", syncSession);
    return () => window.removeEventListener("storage", syncSession);
  }, []);

  useEffect(() => {
    if (!authToken) return;
    fetch("/api/v1/auth/me", {
      headers: { Authorization: `Bearer ${authToken}` },
    })
      .then(async (response) => {
        if (!response.ok) throw new Error("Сеанс истёк");
        const user = (await response.json()) as AuthUser;
        setAuthUser(user);
        localStorage.setItem("pc-configurator-user", JSON.stringify(user));
      })
      .catch(() => {
        setAuthToken("");
        setAuthUser(null);
        localStorage.removeItem("pc-configurator-token");
        localStorage.removeItem("pc-configurator-user");
      });
  }, []);

  useEffect(() => {
    let active = true;
    Promise.all([
      fetch("/api/v1/health").then((r) => {
        if (!r.ok) throw new Error();
        return r.json() as Promise<HealthResponse>;
      }),
      fetch("/api/v1/categories").then((r) => {
        if (!r.ok) throw new Error();
        return r.json() as Promise<Category[]>;
      }),
    ])
      .then(([, cats]) => {
        if (active) {
          setApiStatus("online");
          setCategories(cats);
          setCategoryCounts(Object.fromEntries(cats.map((category) => [category.id, category.componentCount ?? 0])));
        }
      })
      .catch(() => {
        if (active) setApiStatus("offline");
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const timeout = window.setTimeout(() => {
      void loadComponents();
    }, 250);
    return () => window.clearTimeout(timeout);
  }, [search, categoryId, minPrice, maxPrice, manufacturerFilters, specificationFiltersToken, catalogSort, catalogPage]);

  useEffect(() => {
    if (!profileMenuOpen) return;

    const closeProfileMenuOnOutsideClick = (event: PointerEvent) => {
      if (!profileControlRef.current?.contains(event.target as Node))
        setProfileMenuOpen(false);
    };

    document.addEventListener("pointerdown", closeProfileMenuOnOutsideClick);
    return () =>
      document.removeEventListener(
        "pointerdown",
        closeProfileMenuOnOutsideClick,
      );
  }, [profileMenuOpen]);

  useEffect(() => {
    if (!manufacturerMenuOpen && !catalogImportMenuOpen) return;
    const closeMenusOnOutsideClick = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!manufacturerFilterRef.current?.contains(target)) setManufacturerMenuOpen(false);
      if (!catalogImportMenuRef.current?.contains(target)) setCatalogImportMenuOpen(false);
    };
    document.addEventListener('pointerdown', closeMenusOnOutsideClick);
    return () => document.removeEventListener('pointerdown', closeMenusOnOutsideClick);
  }, [manufacturerMenuOpen, catalogImportMenuOpen]);

  function openCreate() {
    setComponentFormError("");
    setEditing(null);
    setForm({
      ...emptyForm,
      categoryId: categoryId || categories[0]?.id || "",
    });
    setModalOpen(true);
  }

  function openEdit(item: ComponentItem) {
    setComponentFormError("");
    setEditing(item);
    const values = readSpecifications(item);
    const requiredValues: Record<string, string> = {};
    for (const field of categories.find(c => c.id === item.categoryId)?.requiredSpecifications ?? []) {
      if (values[field.key] != null) requiredValues[field.key] = String(values[field.key]);
      delete values[field.key];
    }
    setForm({
      categoryId: item.categoryId ?? item.categoryEntity?.id ?? "",
      manufacturer: item.manufacturer,
      model: item.model,
      description: item.description ?? "",
      price: item.price == null ? "" : String(item.price),
      requiredValues,
      extras: extraRows(values, specificationLabels),
      imageUrl: item.imageUrl ?? "",
      imageUrls: getComponentImages(item).slice(1).join("\n"),
    });
    setModalOpen(true);
  }

  async function saveComponent(event: FormEvent) {
    event.preventDefault();
    if (!form.manufacturer.trim() || !form.model.trim()) {
      setComponentFormError("Заполните производителя и модель.");
      return;
    }
    const images = componentImageUrls(form.imageUrl, form.imageUrls);
    if (!images.every(validHttpUrl)) {
      setComponentFormError("Проверьте ссылки на изображения. Укажите по одной ссылке HTTP или HTTPS на строку, до 1000 символов каждая.");
      return;
    }
    if (images.length > 12) {
      setComponentFormError("Можно добавить не более 12 изображений вместе с основным.");
      return;
    }
    const extras = extraValues(form.extras);
    setComponentFormError("");
    setSaving(true);
    setError("");
    const price = form.price === "" ? null : decimal(form.price);
    const payload = {
      categoryId: form.categoryId,
      manufacturer: form.manufacturer.trim(),
      model: form.model.trim(),
      description: form.description || null,
      ...(editing && price === editing.price ? {} : { price }),
      specifications: JSON.stringify({ ...extras, ...Object.fromEntries(activeFields.map(f => [f.key, form.requiredValues[f.key]?.trim()])) }),
      imageUrl: form.imageUrl.trim() || null,
      imageUrls: JSON.stringify(images),
    };
    try {
      const response = await fetch(
        editing ? `/api/v1/components/${editing.id}` : "/api/v1/components",
        {
          method: editing ? "PATCH" : "POST",
          headers: authHeaders(true),
          body: JSON.stringify(payload),
        },
      );
      if (!response.ok) {
        const body = await response.json().catch(() => null);
        throw new Error(
          Array.isArray(body?.message)
            ? body.message.join(", ")
            : body?.message || "Не удалось сохранить комплектующую",
        );
      }
      setModalOpen(false);
      await loadComponents();
      await loadCategories();
    } catch (e) {
      setComponentFormError(e instanceof Error ? e.message : "Ошибка сохранения");
    } finally {
      setSaving(false);
    }
  }

  async function deleteComponent(item: ComponentItem) {
    if (!window.confirm(`Удалить «${item.manufacturer} ${item.model}»?`))
      return;
    try {
      const response = await fetch(`/api/v1/components/${item.id}`, {
        method: "DELETE",
        headers: authHeaders(),
      });
      if (!response.ok) throw new Error("Не удалось удалить комплектующую");
      await loadComponents();
      await loadCategories();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Ошибка удаления");
    }
  }

  const comparedConfigurations = savedConfigurations.filter((configuration) => comparisonIds.includes(configuration.id));
  const matchesCategory = (item: ComponentItem, slug: string) => {
    const values = [item.category, item.categoryEntity?.slug, item.categoryEntity?.name].filter((value): value is string => Boolean(value)).map((value) => value.toLowerCase());
    if (values.includes(slug)) return true;
    return slug === 'psu' && values.some((value) => /psu|power.?supply|блок.*питан/.test(value));
  };
  const numericSpec = (configuration: SavedConfiguration, slug: string, pattern: RegExp) => configuration.components.filter((item) => matchesCategory(item, slug)).reduce((sum, item) => { const raw = getSpecificationEntries(item).find((entry) => pattern.test(entry.label))?.value ?? ""; return sum + Number(raw.replace(",", ".").match(/\d+(?:\.\d+)?/)?.[0] ?? 0); }, 0);
  const hasCategoryComponent = (configuration: SavedConfiguration, slug: string) => configuration.components.some((item) => matchesCategory(item, slug));

  return (
    <div className={`app-shell ${adminPageOpen ? "admin-page-open" : ""}`}>
      <aside className="sidebar">
        <a className="brand" href="/" aria-label="PC Configurator">
          <span className="brand-mark">
            PC<span>.</span>
          </span>
          <span className="brand-caption">CONFIGURATOR</span>
        </a>
        <div className="side-label">РАБОЧАЯ ОБЛАСТЬ</div>
        <a
          className={`nav-link ${activeNav === "catalog" ? "active" : ""}`}
          href="#catalog"
          onClick={(event) => navigateToSection(event, "catalog")}
        >
          <Cpu size={18} /> Комплектующие
        </a>
        <a
          className={`nav-link ${activeNav === "builder" ? "active" : ""}`}
          href="#builder"
          onClick={(event) => navigateToSection(event, "builder")}
        >
          <SlidersHorizontal size={18} /> Конфигуратор
        </a>
        <a
          className={`nav-link ${activeNav === "saved-configurations" ? "active" : ""}`}
          href="#saved-configurations"
          onClick={(event) => navigateToSection(event, "saved-configurations")}
        >
          <Bookmark size={18} /> Сохранённые сборки
        </a>
        <div className="sidebar-bottom">
          {isAdmin && <button className="nav-link admin-sidebar-link" type="button" onClick={() => { setAdminPageOpen(true); void loadAdministration(); window.scrollTo({ top: 0, behavior: 'smooth' }); }}><ShieldCheck size={18} /> Администрирование</button>}
          <div className="api-indicator">
            <span className={`status-dot ${apiStatus}`} />
            <div>
              <strong>Сервер API</strong>
              <small>
                {apiStatus === "online"
                  ? "Подключение установлено"
                  : apiStatus === "checking"
                    ? "Проверка соединения…"
                    : "Нет соединения"}
              </small>
            </div>
          </div>
          <div className="version">
            PC CONFIGURATOR <span>v0.2.0</span>
          </div>
        </div>
      </aside>

      <main className="main-content">
        <header className="topbar">
          <div className="breadcrumb">
            Рабочая область <span>/</span> Каталог комплектующих
          </div>
          <div className="topbar-right">
            <span className="status-pill">
              <span className={`status-dot ${apiStatus}`} />{" "}
              {apiStatus === "online"
                ? "SYSTEM READY"
                : apiStatus === "checking"
                  ? "CONNECTING"
                  : "API OFFLINE"}
            </span>
            {authUser ? (
              <div className="profile-control" ref={profileControlRef}>
                <button
                  className="profile-trigger"
                  type="button"
                  onClick={() => setProfileMenuOpen((open) => !open)}
                  aria-expanded={profileMenuOpen}
                  aria-label="Открыть меню профиля"
                >
                  <span className="user-label">
                    {authUser.displayName || authUser.email}
                  </span>
                  <span className="avatar">
                    {authUser.avatarUrl ? (
                      <img src={authUser.avatarUrl} alt="Фото профиля" />
                    ) : (
                      (authUser.displayName || authUser.email)[0].toUpperCase()
                    )}
                  </span>
                </button>
                {profileMenuOpen && (
                  <div className="profile-menu">
                    <strong>{authUser.displayName || "Профиль"}</strong>
                    <small>{authUser.email}</small>
                    <button type="button" onClick={openProfile}>
                      <Settings size={15} /> Настройки профиля
                    </button>
                    {isAdmin && <button className="mobile-admin-link" type="button" onClick={() => { setProfileMenuOpen(false); setAdminPageOpen(true); void loadAdministration(); window.scrollTo({ top: 0, behavior: 'smooth' }); }}>
                      <ShieldCheck size={15} /> Админ-панель
                    </button>}
                    <button
                      type="button"
                      onClick={() => {
                        setProfileMenuOpen(false);
                        logout();
                      }}
                    >
                      <LogOut size={15} /> Выйти
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <>
                <button
                  className="auth-button"
                  type="button"
                  onClick={() => {
                    setAuthMode("login");
                    setAuthModalOpen(true);
                  }}
                >
                  <LogIn size={15} /> Войти
                </button>
                <div className="avatar">G</div>
              </>
            )}
          </div>
        </header>
        <section className="hero" id="home">
          <div className="hero-copy">
            <div className="eyebrow">
              <span /> PC BUILDING PLATFORM
            </div>
            <h1>
              Собери ПК.
              <br />
              <em>Без компромиссов.</em>
            </h1>
            <p>
              Подбери комплектующие, отфильтруй каталог и создай основу своей
              конфигурации.
            </p>
            <a className="primary-button" href="#catalog">
              Открыть каталог <ArrowRight size={17} />
            </a>
          </div>
          <div className="hero-graphic" aria-hidden="true">
            <div className="graphic-ring ring-one" />
            <div className="graphic-ring ring-two" />
            <div className="graphic-core">
              <Cpu size={76} strokeWidth={1.1} />
            </div>
            <div className="graphic-tag tag-top">
              COMPONENTS <b>02</b>
            </div>
            <div className="graphic-tag tag-bottom">
              <span /> BUILD YOUR SYSTEM
            </div>
            <div className="graphic-cross cross-one">+</div>
            <div className="graphic-cross cross-two">+</div>
          </div>
          <div className="hero-index">
            <strong>{selectedComponents.length}</strong>{" "}
            <span>КОМПЛЕКТУЮЩИХ В СБОРКЕ</span>
          </div>
        </section>

        <section className="section" id="catalog">
          <div className="section-heading">
            <div>
              <div className="eyebrow">COMPONENT SELECTOR</div>
              <h2>Каталог комплектующих</h2>
              <p>
                Выбирай категорию, сравнивай основные параметры и открывай
                карточку комплектующей, чтобы изучить подробные характеристики
                перед добавлением в сборку.
              </p>
            </div>
            {isAdmin && (
              <div className="catalog-admin-actions">
                <div className="catalog-import-menu" ref={catalogImportMenuRef}>
                  <button className="outline-button" type="button" onClick={() => setCatalogImportMenuOpen((open) => !open)} aria-expanded={catalogImportMenuOpen}>
                    <ArrowRight size={15} /> Импорт и обновление каталога
                  </button>
                  {catalogImportMenuOpen && <div className="catalog-import-options">
                    <button type="button" onClick={() => { setCatalogImportMenuOpen(false); void importOnlinerCatalog(); }} disabled={openDbImportBusy || catalogEnrichmentBusy}>
                      <strong>Загрузить актуальный каталог Onliner</strong><span>Товары, цены и все доступные изображения</span>
                    </button>
                    <button type="button" onClick={() => { setCatalogImportMenuOpen(false); void enrichSpecifications(); }} disabled={openDbImportBusy || catalogEnrichmentBusy}>
                      <strong>Дополнить характеристики из Onliner, OpenDB и Open Icecat</strong><span>Сначала находит артикулы Onliner, затем добавляет только отсутствующие параметры</span>
                    </button>
                    <button type="button" onClick={() => { setCatalogImportMenuOpen(false); void enrichCatalog(); }} disabled={openDbImportBusy || catalogEnrichmentBusy}>
                      <strong>Добавить изображения Icecat</strong><span>Только товарам, у которых пока нет фото</span>
                    </button>
                    <button type="button" onClick={() => { setCatalogImportMenuOpen(false); setCatalogDataImportOpen(true); setCatalogDataError(""); }} disabled={catalogDataBusy}>
                      <strong>Загрузить прайс-лист магазина</strong><span>Импортировать CSV или XLSX с предложениями продавца</span>
                    </button>
                  </div>}
                </div>
                <button
                  className="primary-button catalog-add"
                  type="button"
                  onClick={openCreate}
                >
                  <Plus size={17} /> Добавить компонент
                </button>
              </div>
            )}
          </div>
          <div className="category-grid">
            {categories.map((category, index) => {
              const Icon = categoryIcons[category.slug] ?? Cpu;
              return (
                <button
                  className={`category-card ${categoryId === category.id ? "selected" : ""}`}
                  key={category.id}
                  type="button"
                  onClick={() =>
                    setCategoryId(categoryId === category.id ? "" : category.id)
                  }
                >
                  <div className="category-top">
                    <span>{String(index + 1).padStart(2, "0")}</span>
                    <ArrowRight size={16} />
                  </div>
                  <div className="category-content">
                    <div className="category-icon">
                      <Icon size={30} strokeWidth={1.5} />
                    </div>
                    <div className="category-copy">
                      <strong>{category.name}</strong>
                      <small>
                        {categoryCounts[category.id] ??
                          categoryCounts[category.slug] ??
                          0}{" "}
                        компонентов
                      </small>
                    </div>
                  </div>
                  <span className="card-accent" />
                </button>
              );
            })}
          </div>

          <div className="catalog-toolbar">
            <label className="catalog-search">
              <Search size={18} />
              <input
                name="catalog-search" maxLength={4000}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Поиск по модели, производителю..."
              />
            </label>
            {activeSpecificationFilters.filter((filter) => (specificationFilterOptions[filter.key] ?? []).length > 0).map((filter) => (
              <label className="catalog-spec-filter" key={filter.key}>
                <span>{filter.label}</span>
                <select
                  name={`filter-${filter.key}`}
                  value={specificationFilters[filter.key] ?? ""}
                  onChange={(event) => {
                    setSpecificationFilters((current) => ({
                      ...current,
                      [filter.key]: event.target.value,
                    }));
                    setCatalogPage(1);
                  }}
                >
                  <option value="">Все значения</option>
                  {(specificationFilterOptions[filter.key] ?? []).map((value) => (
                    <option value={value} key={value}>{value}</option>
                  ))}
                </select>
              </label>
            ))}
            {activeCharacteristicFilter && characteristicBounds.max > 0 ? (
              <label className="catalog-range-filter">
                <span>{activeCharacteristicFilter.label}: {characteristicMin || characteristicBounds.min} — {characteristicMax || characteristicBounds.max} {activeCharacteristicFilter.unit}</span>
                <div className="dual-range"><input name="characteristic-minimum" aria-label={`${activeCharacteristicFilter.label} от`} type="range" min={characteristicBounds.min} max={characteristicBounds.max} step={characteristicBounds.max <= 10 ? '0.1' : '1'} value={characteristicMin || characteristicBounds.min} onChange={(e) => { setCharacteristicMin(e.target.value); if (characteristicMax && Number(e.target.value) > Number(characteristicMax)) setCharacteristicMax(e.target.value); }} /><input name="characteristic-maximum" aria-label={`${activeCharacteristicFilter.label} до`} type="range" min={characteristicBounds.min} max={characteristicBounds.max} step={characteristicBounds.max <= 10 ? '0.1' : '1'} value={characteristicMax || characteristicBounds.max} onChange={(e) => { setCharacteristicMax(e.target.value); if (characteristicMin && Number(e.target.value) < Number(characteristicMin)) setCharacteristicMin(e.target.value); }} /></div>
              </label>
            ) : (
              <div className="catalog-filter-hint">
                Выберите категорию выше, чтобы фильтровать по характеристикам.
              </div>
            )}
            {activeCategory && manufacturers.length > 0 && <div className="manufacturer-filter" ref={manufacturerFilterRef}><button type="button" onClick={() => setManufacturerMenuOpen((open) => !open)} aria-expanded={manufacturerMenuOpen}>Производители{manufacturerFilters.length ? `: ${manufacturerFilters.length}` : ''}</button>{manufacturerMenuOpen && <div className="manufacturer-options">{manufacturers.map((manufacturer) => <label key={manufacturer}><input type="checkbox" checked={manufacturerFilters.includes(manufacturer)} onChange={() => { setManufacturerFilters((current) => current.includes(manufacturer) ? current.filter((item) => item !== manufacturer) : [...current, manufacturer]); setCatalogPage(1); }} />{manufacturer}</label>)}</div>}</div>}
            <select aria-label="Сортировка" value={catalogSort} onChange={(e) => setCatalogSort(e.target.value as typeof catalogSort)}>
              <option value="name">По названию</option>
              <option value="price-asc">Сначала дешевле</option>
              <option value="price-desc">Сначала дороже</option>
            </select>
            <div className="catalog-price-filter">
              <span>Цена, BYN</span>
              <NumericInput name="minimum-price" aria-label="Минимальная цена" kind="price" placeholder="от"
                value={minPrice} onChange={setMinPrice} aria-invalid={priceRangeError} />
              <b>—</b>
              <NumericInput name="maximum-price" aria-label="Максимальная цена" kind="price" placeholder="до"
                value={maxPrice} onChange={setMaxPrice} aria-invalid={priceRangeError} />
            </div>
          </div>
          {error && (
            <div className="catalog-error" role="alert">
              {error}
            </div>
          )}
          {importMessage && (
            <div className="import-success" role="status">
              {importMessage}
            </div>
          )}
          {quantityError && <p className="catalog-error" role="alert">{quantityError}</p>}
          {(catalogEnrichmentBusy || openDbImportBusy) && onlinerProgress && (
            <div className="enrichment-progress" role="status">
              <div>
                <strong>{openDbImportBusy ? (catalogImportSource === 'onliner' ? 'Импорт каталога Onliner' : catalogImportSource === 'specifications' ? (enrichmentStageLabels[onlinerProgress.stage ?? 'opendb'] ?? 'Дополнение характеристик') : 'Импорт комплектующих') : (enrichmentStageLabels[onlinerProgress.stage ?? 'icecat'] ?? 'Обновление каталога')}: {onlinerProgress.processed} из {onlinerProgress.total}</strong>
                <span>Осталось: {Math.max(0, onlinerProgress.total - onlinerProgress.processed)}{formatRemainingTime(onlinerProgress.estimatedRemainingSeconds) ? ` · примерно ${formatRemainingTime(onlinerProgress.estimatedRemainingSeconds)}` : ''} · добавлено: {onlinerProgress.inserted ?? 0} · обновлено: {onlinerProgress.updatedPrices} · пропущено: {onlinerProgress.skipped} · ошибок: {onlinerProgress.failed}</span>
                {catalogEnrichmentBusy && <>
                  <span>Добавлено фото: {onlinerProgress.addedImages ?? 0} · уже актуальны: {onlinerProgress.unchanged ?? 0} · не найдены в Icecat: {onlinerProgress.notFound ?? 0} · ограничены подпиской: {onlinerProgress.accessDenied ?? 0} · без артикула и ссылки: {onlinerProgress.noPartNumber ?? 0} · без фото: {onlinerProgress.noImages ?? 0}</span>
                  {onlinerProgress.lastMessage && <span>{onlinerProgress.lastMessage}</span>}
                </>}
              </div>
              {(catalogEnrichmentBusy || (openDbImportBusy && (catalogImportSource === 'onliner' || catalogImportSource === 'specifications'))) && <button className="enrichment-cancel" type="button" onClick={() => void cancelActiveCatalogImport()} title="Отменить операцию" aria-label="Отменить операцию"><X size={16} /></button>}
              <div className="enrichment-progress-track"><span style={{ width: `${onlinerProgress.total ? (onlinerProgress.processed / onlinerProgress.total) * 100 : 0}%` }} /></div>
            </div>
          )}
          <div className="catalog-results-heading">
            <strong>Найдено компонентов: {catalogTotal}</strong>
            <button
              className="text-button"
              type="button"
              onClick={() => {
                setSearch("");
                setCategoryId("");
                setCharacteristicMin("");
                setCharacteristicMax("");
                setManufacturerFilters([]);
                setSpecificationFilters({});
                setCatalogSort('name');
                setMinPrice("");
                setMaxPrice("");
              }}
            >
              Сбросить фильтры <X size={15} />
            </button>
          </div>
          {priceRangeError ? (
            <div className="catalog-error" role="alert">Минимальная цена не может быть больше максимальной.</div>
          ) : loading ? (
            <div className="catalog-empty">Загружаем каталог…</div>
          ) : filteredComponents.length === 0 ? (
            <div className="catalog-empty">
              <Cpu size={30} />
              <strong>Комплектующие не найдены</strong>
              <span>
                {isAdmin
                  ? "Измени параметры поиска или добавь первый компонент."
                  : "Измени параметры поиска или загляни позже — каталог будет пополняться."}
              </span>
              {isAdmin && (
                <button
                  className="outline-button"
                  type="button"
                  onClick={openCreate}
                >
                  <Plus size={16} /> Добавить компонент
                </button>
              )}
            </div>
          ) : (
            <>
              {catalogPageCount > 1 && (
                <nav id="catalog-pagination-top" className="catalog-pagination catalog-pagination-top" aria-label="Страницы каталога">
                  <button
                    type="button"
                    className="outline-button"
                    disabled={catalogPage === 1}
                    onClick={() => goToCatalogPage(catalogPage - 1)}
                  >
                    Назад
                  </button>
                  <PageInput page={catalogPage} pages={catalogPageCount} onChange={goToCatalogPage} />
                  <button
                    type="button"
                    className="outline-button"
                    disabled={catalogPage === catalogPageCount}
                    onClick={() => goToCatalogPage(catalogPage + 1)}
                  >
                    Вперёд
                  </button>
                </nav>
              )}
              <div className="component-grid" id="catalog-components">
                {visibleComponents.map(item => (
                  <CatalogCard
                    key={item.id}
                    item={item}
                    category={categories.find(c => c.id === item.categoryId || c.slug === item.category)}
                    quantity={selectedQuantities.get(item.id) ?? 0}
                    onDetails={() => {
                      setDetailsImageIndex(0);
                      setDetailsItem(item);
                    }}
                    onToggle={() => toggleSelectedComponent(item)}
                    admin={isAdmin ? {
                      onEdit: () => openEdit(item),
                      onDelete: () => void deleteComponent(item),
                    } : undefined}
                    controls={multiQuantityCategories.has(item.category) ? {
                      showZero: needsBoardCapacity(item),
                      limit: quantityLimit(item),
                      hint: quantityHint(item),
                      onChange: quantity => setComponentQuantity(item, quantity),
                    } : undefined}
                  />
                ))}
              </div>
            </>
          )}
          {!priceRangeError && catalogPageCount > 1 && (
            <nav className="catalog-pagination" aria-label="Страницы каталога">
              <button
                type="button"
                className="outline-button"
                disabled={catalogPage === 1}
                onClick={() => goToCatalogPage(catalogPage - 1, true)}
              >
                Назад
              </button>
              <PageInput page={catalogPage} pages={catalogPageCount} onChange={page => goToCatalogPage(page, true)} />
              <button
                type="button"
                className="outline-button"
                disabled={catalogPage === catalogPageCount}
                    onClick={() => goToCatalogPage(catalogPage + 1, true)}
              >
                Вперёд
              </button>
            </nav>
          )}
        </section>

        <section className="builder-panel" id="builder">
          <div className="builder-panel-copy">
            <div className="eyebrow">YOUR PC BUILD</div>
            <h2>
              Твоя конфигурация
              <br />
              <em>начинается здесь.</em>
            </h2>
            <p>
              Добавляй комплектующие из каталога, оценивай общую стоимость и
              сохраняй сборки в своём аккаунте.
            </p>
            <label className="configuration-name-label">
              Название сборки
              <input
                value={configurationName}
                maxLength={100}
                onChange={(event) => setConfigurationName(event.target.value)}
                placeholder="Например, игровой ПК"
              />
            </label>
            <button
              className="primary-button save-configuration-button"
              type="button"
              onClick={() => void saveConfiguration()}
              disabled={configurationBusy}
            >
              <Save size={16} />
              {configurationBusy ? "Сохранение…" : "Сохранить конфигурацию"}
            </button>
            <button
              className="outline-button clear-build-button"
              type="button"
              onClick={clearCurrentBuild}
              disabled={!selectedComponents.length}
            >
              <Trash2 size={16} />
              Очистить текущую сборку
            </button>
            {!authUser && (
              <p className="configuration-hint">
                Собирать компьютер можно без регистрации. Вход нужен только для
                сохранения.
              </p>
            )}
            {configurationMessage && (
              <div
                key={configurationMessage}
                className={`configuration-message ${configurationMessage.startsWith("Конфигурация сохранена") || configurationMessage.startsWith("Сборка «") || configurationMessage.startsWith("Загружена сборка") ? "configuration-message-success" : "configuration-message-error"}`}
                role="status"
                aria-live="polite"
              >
                {configurationMessage}
              </div>
            )}
          </div>
          <div className="build-summary">
            <div className="summary-header">
              <span>ТЕКУЩАЯ СБОРКА</span>
              <span className="draft-label">
                {selectedComponents.length} шт.
              </span>
            </div>
            {compatibilityError && (
              <div
                className="compatibility-panel compatibility-error"
                role="alert"
              >
                <AlertTriangle size={15} />
                {compatibilityError}
              </div>
            )}
            {compatibility && (["error", "warning", "info"] as const).map((level) => {
              const findings = compatibility.findings.filter((finding) => finding.level === level);
              if (!findings.length) return null;
              return (
                <div
                  className={`compatibility-panel compatibility-${level}`}
                  role={level === "error" ? "alert" : "status"}
                  aria-live="polite"
                  key={level}
                >
                  {findings.map((finding, index) => (
                    <div
                      className="compatibility-finding"
                      key={`${finding.rule}-${index}`}
                    >
                      {level === "error" ? (
                        <AlertTriangle size={15} />
                      ) : level === "info" ? (
                        <CheckCircle2 size={15} />
                      ) : (
                        <Info size={15} />
                      )}
                      <span>{finding.message}{finding.count > 1 && <strong className="finding-count"> ×{finding.count}</strong>}</span>
                      {finding.level === 'error' && (() => {
                        const rules = finding.rules ?? [finding.rule];
                        const targets = rules.flatMap(rule => replacementTargets(rule).map(item => ({ item, rule })));
                        const reductions = quantityReductions(finding);
                        if (!targets.length && !reductions.length) return null;
                        return (
                          <div className="replacement-tools">
                            {targets.length > 0 && <><span>Подобрать замену:</span>
                              {targets.map(({ item, rule }) => (
                                <button key={item.id} type="button" onClick={() => void loadReplacementSuggestions(item.id, rule)} disabled={replacementLoadingFor !== null}>
                                  {targets.some(other => other.item.category === item.category && other.item.id !== item.id)
                                    ? `${item.manufacturer} ${item.model}` : replacementCategoryLabel(item)}
                                </button>
                              ))}</>}
                            {reductions.map(({ item, nextQuantity }) => (
                              <button key={item.id} type="button" onClick={() => {
                                setComponentQuantity(item, nextQuantity);
                                setReplacementSuggestion(null);
                              }}>
                                {nextQuantity === 0
                                  ? `Убрать из сборки «${item.manufacturer} ${item.model}»`
                                  : reductions.length === 1
                                    ? `Уменьшить количество до ×${nextQuantity}`
                                    : `Уменьшить количество «${item.manufacturer} ${item.model}» до ×${nextQuantity}`}
                              </button>
                            ))}
                            {targets.some(({ item }) => item.id === replacementLoadingFor) && <small>Подбираем совместимые варианты…</small>}
                            {replacementSuggestion && rules.includes(replacementSuggestion.rule) && <div className="replacement-options">
                              {replacementSuggestion.message && <small>{replacementSuggestion.message}</small>}
                              {replacementSuggestion.candidates.map(({ component, improvement, priceDifferencePercent }) => (
                                <div className="replacement-option" key={component.id}>
                                  <div>
                                    <strong>{component.manufacturer} {component.model}</strong>
                                    <span><b className={priceDifferencePercent > 0 ? 'replacement-price-higher' : 'replacement-price-lower'}>{component.price == null ? 'Цена не указана' : `${Number(component.price).toLocaleString('ru-RU', { maximumFractionDigits: 2 })} BYN`} · {priceDifferencePercent > 0 ? '+' : ''}{priceDifferencePercent}%</b> · {improvement === 'better' ? 'характеристики выше' : improvement === 'equal' ? 'аналогичные характеристики' : 'совместимый вариант'}</span>
                                  </div>
                                  <div className="replacement-option-actions">
                                    <button type="button" onClick={() => { setDetailsImageIndex(0); setDetailsItem(component); }}>Характеристики</button>
                                    <button type="button" onClick={() => applyReplacement(replacementSuggestion.targetComponentId, component)}>Выбрать</button>
                                  </div>
                                </div>
                              ))}
                              {!replacementSuggestion.candidates.length && !replacementSuggestion.message && <small>Подходящие варианты не найдены.</small>}
                            </div>}
                          </div>
                        );
                      })()}
                    </div>
                  ))}
                </div>
              );
            })}
            <div className="build-category-slots" id="compatibility">
              <div className="build-slots-heading">
                ВЫБРАННЫЕ КОМПЛЕКТУЮЩИЕ ПО КАТЕГОРИЯМ
              </div>
              {categories.map((category) => {
                const matches = selectedComponents.filter(
                  (item) =>
                    (item.categoryId ?? item.categoryEntity?.id) ===
                      category.id || item.category === category.slug,
                );
                const uniqueMatches = matches.filter(
                  (item, index) =>
                    matches.findIndex(
                      (candidate) => candidate.id === item.id,
                    ) === index,
                );
                return (
                  <div className="build-category-slot" key={category.id}>
                    <span className="build-category-name">{category.name}</span>
                    <div className="build-category-items">
                      {matches.length ? (
                        uniqueMatches.map((item) => {
                          const quantity = matches.filter(
                            (selected) => selected.id === item.id,
                          ).length;
                          const canSetQuantity = multiQuantityCategories.has(
                            item.category,
                          );
                          return (
                            <div className="build-slot-item" key={item.id}>
                              <button
                                type="button"
                                className="selected-component-name"
                                onClick={() => {
                                  setDetailsImageIndex(0);
                                  setDetailsItem(item);
                                }}
                                title="Посмотреть характеристики"
                              >
                                {item.manufacturer} {item.model}
                              </button>
                              {canSetQuantity && (
                                <span className="component-quantity">
                                  <button
                                    type="button"
                                    aria-label={`Уменьшить количество ${item.model}`}
                                    disabled={quantity <= 1}
                                    onClick={() =>
                                      setComponentQuantity(item, quantity - 1)
                                    }
                                  >
                                    <Minus size={12} />
                                  </button>
                                  {buildQuantity(item, quantity)}
                                  <button
                                    type="button"
                                    aria-label={`Увеличить количество ${item.model}`}
                                    title={quantityHint(item)}
                                    disabled={quantity >= quantityLimit(item)}
                                    onClick={() =>
                                      setComponentQuantity(item, quantity + 1)
                                    }
                                  >
                                    <Plus size={12} />
                                  </button>
                                </span>
                              )}
                              <strong>
                                {item.price == null
                                  ? "—"
                                  : `${(Number(item.price) * quantity).toLocaleString("ru-RU", { maximumFractionDigits: 2 })} BYN`}
                              </strong>
                              <button
                                type="button"
                                aria-label={`Убрать ${item.model}`}
                                onClick={() => setComponentQuantity(item, 0)}
                              >
                                <X size={14} />
                              </button>
                            </div>
                          );
                        })
                      ) : (
                        <span className="build-slot-empty">Не выбрано</span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="summary-footer">
              <span>ОБЩАЯ СТОИМОСТЬ</span>
              <strong>
                {selectedComponents
                  .reduce((sum, item) => sum + Number(item.price ?? 0), 0)
                  .toLocaleString("ru-RU", { maximumFractionDigits: 2 })}{" "}
                <small>BYN</small>
              </strong>
              <span className="summary-power">МОЩНОСТЬ</span>
              <strong className="summary-power-value">
                {selectedComponents
                  .reduce((sum, item) => sum + Number(item.powerW ?? 0), 0)
                  .toLocaleString("ru-RU")} <small>Вт</small>
              </strong>
            </div>
          </div>
        </section>
        <section
          className="section saved-configurations"
          id="saved-configurations"
        >
          <div className="section-heading">
            <div>
              <div className="eyebrow">YOUR SAVED BUILDS</div>
              <h2>Сохранённые конфигурации</h2>
              <p>Твои сборки доступны после повторного входа в аккаунт.</p>
            </div>
          </div>
          {!authUser ? (
            <div className="catalog-empty">
              <Bookmark size={26} />
              <strong>Войди, чтобы увидеть сохранённые сборки</strong>
              <button
                className="outline-button"
                type="button"
                onClick={() => {
                  setAuthMode("login");
                  setAuthModalOpen(true);
                }}
              >
                Войти в аккаунт
              </button>
            </div>
          ) : savedConfigurations.length === 0 ? (
            <div className="catalog-empty">
              <Bookmark size={26} />
              <strong>Сохранённых сборок пока нет</strong>
              <span>Добавь комплектующие и сохрани первую конфигурацию.</span>
            </div>
          ) : (
            <div className="saved-config-list">
              {savedConfigurations.map((configuration) => (
                <article className="saved-config-card" key={configuration.id}>
                  <div>
                    <strong>{configuration.name}</strong>
                    <span>
                      {configuration.components.length} комплектующих ·{" "}
                      {Number(configuration.totalPrice).toLocaleString(
                        "ru-RU",
                        { maximumFractionDigits: 2 },
                      )}{" "}
                      BYN · {configuration.totalPowerW} Вт
                    </span>
                    <small>
                      {new Date(
                        configuration.updatedAt || configuration.createdAt,
                      ).toLocaleDateString("ru-RU")}
                    </small>
                  </div>
                  <div className="saved-config-actions">
                    <button
                      className="outline-button"
                      type="button"
                      onClick={() =>
                        loadConfigurationIntoBuilder(configuration)
                      }
                    >
                      Открыть
                    </button>
                    <button
                      className="text-button"
                      type="button"
                      onClick={() =>
                        setPendingConfigurationConfirmation({
                          action: "delete",
                          configuration,
                        })
                      }
                    >
                      Удалить
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
        <section
          className="section configuration-insights"
          aria-labelledby="configuration-insights-title"
        >
          <div className="section-heading">
            <div>
              <h2 id="configuration-insights-title">Сравнение сборок</h2>
            </div>
          </div>
          <div className="power-summary">
            <span>Текущая конфигурация</span>
            <strong>
              {selectedComponents
                .reduce((sum, item) => sum + Number(item.powerW ?? 0), 0)
                .toLocaleString("ru-RU")}{" "}
              <small>Вт</small>
            </strong>
            <small>Комплектующих: {selectedComponents.length}</small>
          </div>
          {!authUser && <div className="comparison-empty"><LogIn size={22} /><strong>Войдите в аккаунт для сравнения сборок</strong><span>Сохранённые конфигурации доступны после авторизации.</span></div>}
          {authUser && (
            <div className="comparison-panel">
              {savedConfigurations.length === 0 ? <div className="comparison-empty"><Bookmark size={22} /><strong>Добавьте сохранённые сборки</strong><span>Сохраните хотя бы две конфигурации, чтобы сравнить их параметры.</span></div> : <div className="comparison-picker">
                <div className="comparison-picker-heading"><strong>Выберите сборки для сравнения</strong><small>До трёх конфигураций</small></div>
                <div className="comparison-options">{savedConfigurations.map((configuration) => (
                  <label className={comparisonIds.includes(configuration.id) ? "selected" : ""} key={configuration.id}>
                    <input
                      type="checkbox"
                      name={`compare-${configuration.id}`}
                      checked={comparisonIds.includes(configuration.id)}
                      onChange={() =>
                        setComparisonIds((ids) =>
                          ids.includes(configuration.id)
                            ? ids.filter((id) => id !== configuration.id)
                            : ids.length < 3
                              ? [...ids, configuration.id]
                              : ids,
                        )
                      }
                    /><span><b>{configuration.name}</b>{configuration.compatibilityStatus === "incompatible" && <em className="comparison-error-badge" title={`Критических ошибок совместимости: ${configuration.compatibilityErrorCount ?? 1}`}><AlertTriangle size={12} /> Есть ошибки</em>}<small>{Number(configuration.totalPrice).toLocaleString("ru-RU")} BYN · {configuration.totalPowerW} Вт</small></span>
                  </label>
                ))}</div></div>}
              {comparisonIds.length >= 2 && (
                <div
                  className="comparison-table"
                  role="region"
                  aria-label="Сравнение конфигураций"
                >
                  <div className="comparison-row comparison-header">
                    <span>Параметр</span>
                    {savedConfigurations
                      .filter((configuration) =>
                        comparisonIds.includes(configuration.id),
                      )
                      .map((configuration) => (
                        <strong key={configuration.id}>
                          {configuration.name}{configuration.compatibilityStatus === "incompatible" && <em className="comparison-header-error" title={`В сборке критических ошибок: ${configuration.compatibilityErrorCount ?? 1}`}><AlertTriangle size={13} /></em>}
                        </strong>
                      ))}
                  </div>
                  {[
                    [
                      "Комплектующих",
                      (configuration: SavedConfiguration) =>
                        configuration.components.length,
                    ],
                    [
                      "Стоимость",
                      (configuration: SavedConfiguration) =>
                        `${Number(configuration.totalPrice).toLocaleString("ru-RU")} BYN`,
                    ],
                    [
                      "Энергопотребление",
                      (configuration: SavedConfiguration) =>
                        `${Number(configuration.totalPowerW).toLocaleString("ru-RU")} Вт`,
                    ],
                  ].map(([label, value]) => (
                    <div className="comparison-row" key={String(label)}>
                      <span>{String(label)}</span>
                      {savedConfigurations
                        .filter((configuration) =>
                          comparisonIds.includes(configuration.id),
                        )
                        .map((configuration) => (
                          <strong className={label === "Стоимость" ? (Number(configuration.totalPrice) > 0 && Number(configuration.totalPrice) === Math.min(...comparedConfigurations.map((item) => Number(item.totalPrice)).filter((value) => value > 0)) ? "comparison-best" : "") : label === "Энергопотребление" ? (Number(configuration.totalPowerW) > 0 && Number(configuration.totalPowerW) === Math.min(...comparedConfigurations.map((item) => Number(item.totalPowerW)).filter((value) => value > 0)) ? "comparison-best" : "") : ""} key={configuration.id}>
                            {(
                              value as (
                                configuration: SavedConfiguration,
                              ) => string | number
                            )(configuration)}
                          </strong>
                        ))}
                    </div>
                  ))}
                  {([['Видеопамять', 'gpu', /память видеокарты|объём памяти/i, 'ГБ'], ['Мощность БП', 'psu', /мощност/i, 'Вт'], ['ОЗУ', 'ram', /объём памяти|ёмкост/i, 'ГБ'], ['Частота ОЗУ', 'ram', /частот/i, 'МГц'], ['Ядра CPU', 'cpu', /яд(?:ра|ер)/i, ''], ['Потоки CPU', 'cpu', /потоки/i, ''], ['Частота CPU', 'cpu', /частот/i, 'ГГц'], ['Накопители', 'storage', /ёмкост|объём/i, 'ГБ'] ] as const).map(([label, slug, pattern, unit]) => { const values = comparedConfigurations.map((configuration) => ({ value: numericSpec(configuration, slug, pattern), present: hasCategoryComponent(configuration, slug) })); const comparable = values.filter((entry) => entry.present && entry.value > 0); const best = comparable.length >= 2 ? Math.max(...comparable.map((entry) => entry.value)) : null; return <div className="comparison-row" key={label}><span>{label}</span>{values.map((entry, index) => <strong className={!entry.present ? 'comparison-missing' : best != null && entry.value === best ? 'comparison-best' : ''} title={!entry.present ? `В сборке «${comparedConfigurations[index].name}» компонент не выбран` : undefined} key={comparedConfigurations[index].id}>{!entry.present ? 'Не выбрано' : entry.value ? `${entry.value} ${unit}` : '—'}</strong>)}</div>; })}
                </div>
              )}
            </div>
          )}
        </section>
        {isAdmin && adminPageOpen && (
          <section
            className="section admin-section"
            aria-labelledby="admin-title"
          >
            <div className="section-heading">
              <div>
                <div className="eyebrow">ADMINISTRATION</div>
                <h2 id="admin-title">
                  Пользователи и сохранённые конфигурации
                </h2>
                <p>
                  Управляйте ролями зарегистрированных пользователей и
                  просматривайте все сохранённые сборки.
                </p>
              </div>
              <div className="admin-header-actions"><button className="outline-button" type="button" onClick={() => void loadAdministration()}>Обновить</button><button className="text-button" type="button" onClick={() => setAdminPageOpen(false)}>Вернуться в каталог</button></div>
            </div>
            {adminError && (
              <div className="catalog-error" role="alert">
                {adminError}
              </div>
            )}
            <div className="admin-grid">
              <section>
                <h3>Пользователи</h3>
                <input className="admin-user-filter" name="admin-user-search" maxLength={254} value={adminUserSearch} onChange={(event) => setAdminUserSearch(event.target.value)} placeholder="Поиск по имени или email" />
                <div className="admin-list">
                  {adminUsers.filter((user) => `${user.displayName ?? ""} ${user.email}`.toLowerCase().includes(adminUserSearch.toLowerCase())).map((user) => (
                    <div className="admin-row" key={user.id}>
                      <span>
                        <strong>{user.displayName || user.email}</strong>
                        <small>
                          {user.email} · сборок: {user.configurationCount}
                        </small>
                      </span>
                      <select
                        name={`role-${user.id}`}
                        value={user.role}
                        onChange={(event) =>
                          void updateUserRole(
                            user.id,
                            event.target.value as "USER" | "ADMIN",
                          )
                        }
                      >
                        <option value="USER">Пользователь</option>
                        <option value="ADMIN">Администратор</option>
                      </select>
                      <button className="outline-button" type="button" onClick={() => setAdminConfigurationOwnerId((ownerId) => ownerId === user.id ? null : user.id)}>Сборки</button>
                    </div>
                  ))}
                </div>
              </section>
              <section>
                <h3>Сохранённые сборки пользователей</h3>
                <div className="admin-list">
                  {adminConfigurations.filter((configuration) => !adminConfigurationOwnerId || configuration.ownerId === adminConfigurationOwnerId).map((configuration) => (
                    <div className="admin-row admin-configuration-row" key={configuration.id}>
                      <span>
                        <strong>{configuration.name}</strong>
                        <small>
                          {configuration.ownerName || configuration.ownerEmail}{" "}
                          · {configuration.componentCount} шт. ·{" "}
                          {Number(configuration.totalPowerW).toLocaleString(
                            "ru-RU",
                          )}{" "}
                          Вт
                        </small>
                      </span>
                      <strong>
                        {Number(configuration.totalPrice).toLocaleString(
                          "ru-RU",
                        )}{" "}
                        BYN
                      </strong>
                      <button className="outline-button" type="button" onClick={() => { setSelectedComponents(configuration.components); setAdminPageOpen(false); setTimeout(() => document.getElementById("builder")?.scrollIntoView({ behavior: "smooth" }), 0); }}>Открыть</button>
                    </div>
                  ))}
                </div>
              </section>
            </div>
          </section>
        )}
        {isAdmin && adminPageOpen && (
          <section
            className="section admin-reference"
            aria-labelledby="reference-title"
          >
            <div className="section-heading">
              <div>
                <div className="eyebrow">REFERENCE DATA</div>
                <h2 id="reference-title">Справочник категорий</h2>
                <p>
                  Категории используются для организации каталога и проверки
                  совместимости.
                </p>
              </div>
              <button
                className="outline-button"
                type="button"
                onClick={() => setCategoryEditor({ category: null, name: "", slug: "", description: "" })}
              >
                Добавить категорию
              </button>
            </div>
            <div className="admin-list reference-list">
              {adminCategories.map((category) => (
                <div className="admin-row" key={category.id}>
                  <span>
                    <strong>{category.name}</strong>
                    <small>
                      {category.slug}
                      {category.description ? ` · ${category.description}` : ""}
                    </small>
                  </span>
                  <span className="reference-actions">
                    <button type="button" className="text-button" onClick={() => void moveCategory(category.id, -1)}>↑</button>
                    <button type="button" className="text-button" onClick={() => void moveCategory(category.id, 1)}>↓</button>
                    <button
                      type="button"
                      className="text-button"
                      onClick={() => setCategoryEditor({ category, name: category.name, slug: category.slug, description: category.description ?? "" })}
                    >
                      Переименовать
                    </button>
                    <button
                      type="button"
                      className="text-button"
                      onClick={() => void deleteCategory(category)}
                    >
                      Удалить
                    </button>
                  </span>
                </div>
              ))}
            </div>
          </section>
        )}
        <footer className="footer">
          <span>
            PC<span className="red">.</span> CONFIGURATOR
          </span>
          <span>
            BUILT FOR YOUR NEXT BUILD <Activity size={13} />
          </span>
          <span>2026</span>
        </footer>
      </main>

      {pendingConfigurationConfirmation && (
        <div
          className="modal-backdrop confirmation-modal-backdrop"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !configurationBusy)
              setPendingConfigurationConfirmation(null);
          }}
        >
          <section
            className="component-modal action-confirmation-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="configuration-confirmation-title"
          >
            <div className="modal-heading">
              <div>
                <div className="eyebrow">PC CONFIGURATOR</div>
                <h2 id="configuration-confirmation-title">
                  {pendingConfigurationConfirmation.action === "delete"
                    ? "Удалить сборку?"
                    : pendingConfigurationConfirmation.action === "clear"
                      ? "Очистить текущую сборку?"
                      : "Обновить сборку?"}
                </h2>
              </div>
              <button
                type="button"
                className="modal-close"
                aria-label="Закрыть"
                disabled={configurationBusy}
                onClick={() => setPendingConfigurationConfirmation(null)}
              >
                <X size={20} />
              </button>
            </div>
            <p>
              {pendingConfigurationConfirmation.action === "delete" && pendingConfigurationConfirmation.configuration ? (
                <>
                  Вы действительно хотите удалить сборку{" "}
                  <strong>
                    «{pendingConfigurationConfirmation.configuration.name}»
                  </strong>
                  ?
                </>
              ) : pendingConfigurationConfirmation.action === "clear" ? (
                <>Все выбранные комплектующие будут удалены из конструктора. Сохранённые сборки не изменятся.</>
              ) : (
                <>
                  Сборка с названием{" "}
                  <strong>
                    «{pendingConfigurationConfirmation.configuration?.name}»
                  </strong>{" "}
                  уже существует. Заменить её текущей конфигурацией? Старый
                  состав сборки будет перезаписан.
                </>
              )}
            </p>
            {(pendingConfigurationConfirmation.action === "delete" || pendingConfigurationConfirmation.action === "clear") && (
              <p className="confirmation-warning">
                Это действие нельзя отменить.
              </p>
            )}
            <div className="confirmation-modal-actions">
              <button
                className="outline-button"
                type="button"
                disabled={configurationBusy}
                onClick={() => setPendingConfigurationConfirmation(null)}
              >
                Отмена
              </button>
              <button
                className="primary-button"
                type="button"
                disabled={configurationBusy}
                onClick={confirmPendingConfigurationAction}
              >
                {configurationBusy
                  ? pendingConfigurationConfirmation.action === "delete"
                    ? "Удаление…"
                    : "Сохранение…"
                  : pendingConfigurationConfirmation.action === "delete"
                    ? "Да, удалить"
                    : pendingConfigurationConfirmation.action === "clear"
                      ? "Да, очистить"
                      : "Да, обновить"}
              </button>
            </div>
          </section>
        </div>
      )}

      {authModalOpen && (
        <div
          className="modal-backdrop"
          role="presentation"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setAuthModalOpen(false);
          }}
        >
          <form className="component-modal auth-modal" onSubmit={submitAuth} noValidate>
            <div className="modal-heading">
              <div>
                <div className="eyebrow">PC CONFIGURATOR ACCOUNT</div>
                <h2>
                  {authMode === "login" ? "Вход в систему" : "Регистрация"}
                </h2>
              </div>
              <button
                type="button"
                className="modal-close"
                aria-label="Закрыть"
                onClick={() => setAuthModalOpen(false)}
              >
                <X size={20} />
              </button>
            </div>
            <label>
              Email
              <input
                name="email"
                autoComplete="email"
                required
                type="email"
                maxLength={254}
                value={authEmail}
                aria-invalid={Boolean(authError && (!authEmail.trim() || !emailPattern.test(authEmail.trim())))}
                aria-describedby={authError ? "auth-validation-error" : undefined}
                onChange={(e) => {
                  setAuthEmail(e.target.value);
                  setAuthError("");
                }}
              />
            </label>
            <label>
              Пароль
              <input
                name="password"
                autoComplete={
                  authMode === "login" ? "current-password" : "new-password"
                }
                required
                type="password"
                minLength={authMode === "register" ? 8 : 1}
                maxLength={72}
                value={authPassword}
                aria-invalid={Boolean(authError && !authPassword)}
                aria-describedby={authError ? "auth-validation-error" : undefined}
                onChange={(e) => {
                  setAuthPassword(e.target.value);
                  setAuthError("");
                }}
              />
            </label>
            {authError && (
              <div id="auth-validation-error" className="catalog-error" role="alert">
                {authError}
              </div>
            )}
            <div className="modal-actions">
              <button
                className="text-button"
                type="button"
                onClick={() => {
                  setAuthMode(authMode === "login" ? "register" : "login");
                  setAuthError("");
                }}
              >
                {authMode === "login"
                  ? "Создать аккаунт"
                  : "Уже есть аккаунт? Войти"}
              </button>
              <button className="primary-button" type="submit">
                {authMode === "login" ? "Войти" : "Зарегистрироваться"}
              </button>
            </div>
          </form>
        </div>
      )}

      {profileModalOpen && (
        <div
          className="modal-backdrop"
          role="presentation"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && !profileBusy)
              setProfileModalOpen(false);
          }}
        >
          <form
            className="component-modal profile-modal"
            onSubmit={submitProfile}
          >
            <div className="modal-heading">
              <div>
                <div className="eyebrow">ACCOUNT SETTINGS</div>
                <h2>Настройки профиля</h2>
              </div>
              <button
                type="button"
                className="modal-close"
                aria-label="Закрыть"
                disabled={profileBusy}
                onClick={() => setProfileModalOpen(false)}
              >
                <X size={20} />
              </button>
            </div>
            <div className="profile-avatar-editor">
              <span className="profile-avatar-large">
                {profileAvatarUrl ? (
                  <img
                    src={profileAvatarUrl}
                    alt="Предпросмотр фото профиля"
                    width="64"
                    height="64"
                  />
                ) : (
                  (authUser?.displayName ||
                    authUser?.email ||
                    "G")[0].toUpperCase()
                )}
              </span>
              <label className="avatar-upload">
                <Camera size={16} /> Выбрать фото
                <input
                  name="profile-avatar"
                  type="file"
                  accept="image/*"
                  onChange={(e) =>
                    void selectProfileAvatar(e.target.files?.[0] ?? null)
                  }
                />
              </label>
              {profileAvatarUrl && (
                <button
                  className="text-button"
                  type="button"
                  onClick={() => setProfileAvatarUrl(null)}
                >
                  Удалить фото
                </button>
              )}
            </div>
            <label>
              Имя аккаунта
              <input name="profile-display-name" autoComplete="name" minLength={2} maxLength={80} value={profileDisplayName} onChange={(e) => setProfileDisplayName(e.target.value)} />
            </label>
            <label>
              Email
              <input
                name="profile-email"
                autoComplete="email"
                required
                type="email"
                maxLength={254}
                value={profileEmail}
                onChange={(e) => setProfileEmail(e.target.value)}
              />
            </label>
            <label>
              Текущий пароль{" "}
              <small className="field-hint">
                Нужен только при смене почты или пароля.
              </small>
              <input
                name="current-password"
                autoComplete="current-password"
                type="password"
                maxLength={72}
                value={profileCurrentPassword}
                onChange={(e) => setProfileCurrentPassword(e.target.value)}
              />
            </label>
            <label>
              Новый пароль
              <input
                name="new-password"
                autoComplete="new-password"
                type="password"
                minLength={8}
                maxLength={72}
                value={profileNewPassword}
                onChange={(e) => setProfileNewPassword(e.target.value)}
                placeholder="Оставьте пустым, чтобы не менять"
              />
            </label>
            {profileError && (
              <div className="catalog-error" role="alert">
                {profileError}
              </div>
            )}
            <div className="modal-actions">
              <button
                className="text-button"
                type="button"
                disabled={profileBusy}
                onClick={() => setProfileModalOpen(false)}
              >
                Отмена
              </button>
              <button
                className="primary-button"
                type="submit"
                disabled={profileBusy}
              >
                {profileBusy ? "Сохранение…" : "Сохранить изменения"}
              </button>
            </div>
          </form>
        </div>
      )}

      {catalogDataImportOpen && (
        <div
          className="modal-backdrop"
          role="presentation"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && !catalogDataBusy)
              setCatalogDataImportOpen(false);
          }}
        >
          <form
            className="component-modal catalog-import-modal"
            onSubmit={importCatalogData}
          >
            <div className="modal-heading">
              <div>
                <div className="eyebrow">CATALOG DATA IMPORT</div>
                <h2>Цены и изображения</h2>
              </div>
              <button
                type="button"
                className="modal-close"
                aria-label="Закрыть"
                disabled={catalogDataBusy}
                onClick={() => setCatalogDataImportOpen(false)}
              >
                <X size={20} />
              </button>
            </div>
            <p className="details-description">
              Импорт сопоставляет позиции только по артикулу производителя
              (MPN), поэтому не подменяет цену или фото у похожей, но другой
              модели.
            </p>
            <label>
              Название источника
              <input
                required
                maxLength={120}
                value={catalogDataSource}
                placeholder="Например, OnLife / Open Icecat"
                onChange={(e) => setCatalogDataSource(e.target.value)}
              />
            </label>
            <label>
              Файл прайс-листа
              <input
                required
                type="file"
                accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                onChange={(e) =>
                  setCatalogDataFile(e.target.files?.[0] ?? null)
                }
              />
              <small className="field-hint">
                Столбцы: partNumber (или mpn/артикул), manufacturer, price,
                productUrl, imageUrl, imageUrls, shop. Если указан shop, price
                импортируется как отдельное предложение магазина. Цена — в BYN;
                поддерживаются CSV и XLSX.
              </small>
            </label>
            {catalogDataError && (
              <div className="catalog-error" role="alert">
                {catalogDataError}
              </div>
            )}
            <div className="modal-actions">
              <button
                className="text-button"
                type="button"
                disabled={catalogDataBusy}
                onClick={() => setCatalogDataImportOpen(false)}
              >
                Отмена
              </button>
              <button
                className="primary-button"
                type="submit"
                disabled={catalogDataBusy}
              >
                {catalogDataBusy ? "Импорт…" : "Загрузить прайс-лист"}
              </button>
            </div>
          </form>
        </div>
      )}

      {detailsItem && (
        <div
          className="modal-backdrop"
          role="presentation"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setDetailsItem(null);
          }}
        >
          <div
            className="component-modal details-modal"
            role="dialog"
            aria-modal="true"
            aria-label="Характеристики комплектующей"
          >
            <div className="modal-heading">
              <div>
                <div className="eyebrow">COMPONENT DETAILS</div>
                <h2>
                  {detailsItem.manufacturer} {detailsItem.model}
                </h2>
              </div>
              <button
                type="button"
                className="modal-close"
                aria-label="Закрыть"
                onClick={() => setDetailsItem(null)}
              >
                <X size={20} />
              </button>
            </div>
            <div className="details-meta">
              <span>
                {detailsItem.categoryEntity?.name ??
                  categories.find((c) => c.id === detailsItem.categoryId)
                    ?.name ??
                  detailsItem.category}
              </span>
              <strong>
                {detailsItem.price == null
                  ? "Цена не указана"
                  : `${Number(detailsItem.price).toLocaleString("ru-RU", { maximumFractionDigits: 2 })} BYN`}
              </strong>
            </div>
            {detailImages.length > 0 && (
              <div className="details-gallery">
                <div className="details-gallery-main">
                  <img
                    src={detailImages[Math.min(detailsImageIndex, detailImages.length - 1)]}
                    alt={`${detailsItem.manufacturer} ${detailsItem.model}, фото ${detailsImageIndex + 1}`}
                  />
                  {detailImages.length > 1 && (
                    <>
                      <button
                        type="button"
                        className="gallery-arrow gallery-prev"
                        aria-label="Предыдущее изображение"
                        onClick={() =>
                          setDetailsImageIndex(
                            (index) =>
                              (index - 1 + detailImages.length) % detailImages.length,
                          )
                        }
                      >
                        <ChevronLeft size={20} />
                      </button>
                      <button
                        type="button"
                        className="gallery-arrow gallery-next"
                        aria-label="Следующее изображение"
                        onClick={() =>
                          setDetailsImageIndex(
                            (index) =>
                              (index + 1) % detailImages.length,
                          )
                        }
                      >
                        <ChevronRight size={20} />
                      </button>
                      <span className="gallery-counter">
                        {detailsImageIndex + 1} /{" "}
                        {detailImages.length}
                      </span>
                    </>
                  )}
                </div>
                {detailImages.length > 1 && (
                  <div className="details-gallery-thumbs">
                    {detailImages.map((url, index) => (
                      <button
                        type="button"
                        key={url}
                        className={index === detailsImageIndex ? "active" : ""}
                        onClick={() => setDetailsImageIndex(index)}
                        aria-label={`Показать фото ${index + 1}`}
                      >
                        <img src={url} alt="" />
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
            {detailsItem.description?.trim() && (
              <section className="specification-group">
                <h3>Описание</h3>
                <p className="details-description">{detailsItem.description}</p>
              </section>
            )}
            {detailsItem.manufacturerPartNumber && (
              <p className="details-source">
                Артикул производителя: {detailsItem.manufacturerPartNumber}
              </p>
            )}
            {detailsItem.priceSource && (
              <p className="details-source">
                Источник цены:{" "}
                {detailsItem.priceUrl ? (
                  <a
                    href={detailsItem.priceUrl}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {detailsItem.priceSource}
                  </a>
                ) : (
                  detailsItem.priceSource
                )}
                {detailsItem.priceUpdatedAt
                  ? ` · обновлено ${new Date(detailsItem.priceUpdatedAt).toLocaleDateString("ru-RU")}`
                  : ""}
              </p>
            )}
            {detailOffers.length > 0 && (
              <section className="price-offers">
                <h3>Предложения магазинов</h3>
                {detailOffers.map((offer, index) => (
                  <div
                    className="price-offer"
                    key={`${offer.shop}-${offer.price}-${index}`}
                  >
                    <span>{offer.shop}</span>
                    <strong>
                      {offer.price.toLocaleString("ru-RU", {
                        maximumFractionDigits: 2,
                      })}{" "}
                      BYN
                    </strong>
                    {offer.url && (
                      <a href={offer.url} target="_blank" rel="noreferrer">
                        В магазин
                      </a>
                    )}
                  </div>
                ))}
              </section>
            )}
            {detailsItem.imageSource && (
              <p className="details-source">
                Источник изображения:{" "}
                {detailsItem.imageSource === "Open Icecat" ? (
                  <a href="https://icecat.biz" target="_blank" rel="noreferrer">
                    Specs Icecat
                  </a>
                ) : (
                  detailsItem.imageSource
                )}
              </p>
            )}
            {detailSpecs.length ? (
              <div className="specification-groups">
                {groupSpecifications(detailSpecs).map(
                  (group) => (
                    <section className="specification-group" key={group.title}>
                      <h3>{group.title}</h3>
                      <div className="specification-grid">
                        {group.entries.map((entry, index) => (
                          <div
                            className="specification-item"
                            key={`${entry.label}-${index}`}
                          >
                            <span>{entry.label}</span>
                            <strong>{entry.value}</strong>
                          </div>
                        ))}
                      </div>
                    </section>
                  ),
                )}
              </div>
            ) : (
              <div className="catalog-empty details-empty">
                Для этой комплектующей подробные характеристики пока не
                загружены.
              </div>
            )}
            <div className="modal-actions">
              <button
                className="outline-button"
                type="button"
                title={needsBoardCapacity(detailsItem) ? quantityHint(detailsItem) : undefined}
                disabled={needsBoardCapacity(detailsItem) && (selectedQuantities.get(detailsItem.id) ?? 0) >= quantityLimit(detailsItem)}
                onClick={() => {
                  if (needsBoardCapacity(detailsItem)) {
                    setComponentQuantity(detailsItem, (selectedQuantities.get(detailsItem.id) ?? 0) + 1);
                  } else toggleSelectedComponent(detailsItem);
                  setDetailsItem(null);
                }}
              >
                <Plus size={15} /> Добавить в сборку
              </button>
              {isAdmin && (
                <button
                  className="primary-button"
                  type="button"
                  onClick={() => {
                    const item = detailsItem;
                    setDetailsItem(null);
                    openEdit(item);
                  }}
                >
                  Редактировать
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {modalOpen && (
        <div
          className="modal-backdrop"
          role="presentation"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setModalOpen(false);
          }}
        >
          <form className="component-modal" onSubmit={saveComponent}>
            <div className="modal-heading">
              <div>
                <div className="eyebrow">
                  {editing ? "EDIT COMPONENT" : "NEW COMPONENT"}
                </div>
                <h2>{editing ? "Редактирование" : "Новая комплектующая"}</h2>
              </div>
              <button
                type="button"
                className="modal-close"
                aria-label="Закрыть"
                onClick={() => setModalOpen(false)}
              >
                <X size={20} />
              </button>
            </div>
            <label>
              Категория
              <select
                required
                value={form.categoryId}
                onChange={(e) =>
                  setForm({ ...form, categoryId: e.target.value, requiredValues: {} })
                }
              >
                <option value="">Выберите категорию</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
            <div className="modal-two-columns">
              <label>
                Производитель
                <input
                  required
                  maxLength={120}
                  value={form.manufacturer}
                  onChange={(e) =>
                    setForm({ ...form, manufacturer: e.target.value })
                  }
                />
              </label>
              <label>
                Модель
                <input
                  required
                  maxLength={180}
                  value={form.model}
                  onChange={(e) => setForm({ ...form, model: e.target.value })}
                />
              </label>
            </div>
            {activeFields.length > 0 && <fieldset className="required-specifications">
              <legend>Обязательные характеристики</legend>
              <div className="modal-two-columns">
                {activeFields.map(field => {
                  const value = form.requiredValues[field.key] ?? "";
                  const change = (next: string) => setForm({ ...form, requiredValues: { ...form.requiredValues, [field.key]: next } });
                  const options = field.kind === "cooling" ? ["воздушное", "жидкостное"] : field.kind === "dimm" ? ["DIMM", "SO-DIMM"] : null;
                  const kind = field.kind;
                  return <label key={field.key}>{field.label}
                    {options ? <select required value={value} onChange={e => change(e.target.value)}>
                      <option value="">Выберите значение</option>{options.map(o => <option key={o}>{o}</option>)}
                    </select> : kind === "count" || kind === "positiveCount" || kind === "positive" ? (
                      <NumericInput required kind={kind} value={value} onChange={change} />
                    ) : (
                      <input required value={value} pattern=".*\S.*"
                        placeholder={kind === 'driveInterface' ? 'SATA 3.0 или PCIe 4.0 x4' : undefined}
                        onChange={e => change(e.target.value)} />
                    )}
                  </label>;
                })}
              </div>
            </fieldset>}
            <div className="modal-two-columns">
              <label>
                Цена, BYN
                <NumericInput name="component-price" kind="price" value={form.price}
                  onChange={price => setForm({ ...form, price })} />
              </label>
            </div>
            <label>
              Описание
              <textarea
                rows={3}
                value={form.description}
                onChange={(e) =>
                  setForm({ ...form, description: e.target.value })
                }
              />
            </label>
            <AdditionalSpecifications rows={form.extras} category={formCategory?.slug ?? ""}
              labels={specificationLabels} requiredFields={requiredFields}
              onChange={extras => setForm({ ...form, extras })} />
            <label>
              Ссылка на изображение
              <input
                type="url"
                maxLength={1000}
                value={form.imageUrl}
                onChange={(e) => setForm({ ...form, imageUrl: e.target.value })}
              />
            </label>
            <label>
              Дополнительные изображения
              <textarea
                rows={3}
                placeholder="https://...\nhttps://..."
                value={form.imageUrls}
                onChange={(e) =>
                  setForm({ ...form, imageUrls: e.target.value })
                }
              />
              <small className="field-hint">
                По одной ссылке HTTP или HTTPS на строку. Всего до 12 изображений вместе с основным.
              </small>
            </label>
            {componentFormError && <p className="catalog-error" role="alert">{componentFormError}</p>}
            <div className="modal-actions">
              <button
                className="text-button"
                type="button"
                onClick={() => setModalOpen(false)}
              >
                Отмена
              </button>
              <button
                className="primary-button"
                type="submit"
                disabled={saving}
              >
                {saving
                  ? "Сохранение…"
                  : editing
                    ? "Сохранить"
                    : "Создать компонент"}
              </button>
            </div>
          </form>
        </div>
      )}
      {categoryEditor && (
        <div className="modal-backdrop">
          <form className="component-modal" onSubmit={saveCategoryEditor}>
            <div className="modal-heading">
              <h2>{categoryEditor.category ? "Редактирование категории" : "Новая категория"}</h2>
              <button className="modal-close" type="button" onClick={() => setCategoryEditor(null)}><X size={20} /></button>
            </div>
            <label>Название
              <input required maxLength={100} value={categoryEditor.name}
                onChange={e => setCategoryEditor({ ...categoryEditor, name: e.target.value, error: "" })} />
            </label>
            <label>Системный код
              <input required maxLength={40} disabled={Boolean(categoryEditor.category)} value={categoryEditor.slug}
                onChange={e => setCategoryEditor({ ...categoryEditor, slug: e.target.value, error: "" })} />
            </label>
            <label>Описание
              <textarea rows={3} maxLength={500} value={categoryEditor.description}
                onChange={e => setCategoryEditor({ ...categoryEditor, description: e.target.value })} />
            </label>
            {categoryEditor.error && <p className="catalog-error" role="alert">{categoryEditor.error}</p>}
            <div className="modal-actions">
              <button className="text-button" type="button" onClick={() => setCategoryEditor(null)}>Отмена</button>
              <button className="primary-button" type="submit">Сохранить</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
export default App;
