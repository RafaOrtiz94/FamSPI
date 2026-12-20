import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  FiAlertCircle,
  FiCheckCircle,
  FiEdit2,
  FiFilter,
  FiMail,
  FiPlus,
  FiRefreshCw,
  FiRotateCcw,
  FiSearch,
  FiUserPlus,
  FiUsers,
  FiXCircle,
  FiZap,
} from "react-icons/fi";
import toast from "react-hot-toast";
import { useSearchParams } from "react-router-dom";
import RegisterCollaboratorModal from "../components/RegisterCollaboratorModal";

import { createUser, getUsers, updateUser, getUserRoles } from "../../../core/api/usersApi";
import { useAuth } from "../../../core/auth/AuthContext";
import { getDepartments } from "../../../core/api/departmentsApi";
import Button from "../../../core/ui/components/Button";
import Card from "../../../core/ui/components/Card";
import Input from "../../../core/ui/components/Input";
import Modal from "../../../core/ui/components/Modal";
import Select from "../../../core/ui/components/Select";
import { motion, useReducedMotion } from "framer-motion";
import { EmptyIllustrated, fadeUp } from "../components/ui/ThKit";

const ROLE_OPTIONS = [
  { label: "Pendiente", value: "pendiente" },
  { label: "Gerencia", value: "gerencia" },
  { label: "Comercial", value: "comercial" },
  { label: "Servicio Técnico", value: "servicio_tecnico" },
  { label: "Técnico", value: "tecnico" },
  { label: "Responsable Técnico", value: "responsable_tecnico" },
  { label: "Finanzas", value: "finanzas" },
  { label: "Talento Humano", value: "talento_humano" },
  { label: "TI", value: "ti" },
  { label: "Usuario", value: "usuario" },
];

const EMPTY_FORM = {
  fullname: "",
  email: "",
  role: "pendiente",
  department_id: "",
  google_id: "",
  username: "",
  account_expires_at: "",
};

const formatDate = (value) => {
  if (!value) return "Sin fecha";
  try {
    return new Date(value).toLocaleDateString("es-EC", {
      year: "numeric",
      month: "short",
      day: "2-digit",
    });
  } catch {
    return "Sin fecha";
  }
};

// Primer login sin contratación: activo y sin ficha. has_collaborator_profile solo
// llega para roles de administración; si falta, no se marca.
const needsRegistration = (user) => user.active !== false && user.has_collaborator_profile === false;

const isDepartmentInactive = (department) =>
  String(department?.status || "active").toLowerCase() === "inactive" || department?.active === false;

const getRoleLabel = (role) =>
  ROLE_OPTIONS.find((option) => option.value === role)?.label || role || "Pendiente";

const buildDepartmentOption = (department) => ({
  label: `${department.name}${isDepartmentInactive(department) ? " (inactivo)" : ""}`,
  value: String(department.id),
});

// Strip de métricas en una sola superficie con dividers (no hero-metric cards)
const MetricsStrip = ({ items }) => (
  <Card className="overflow-hidden p-0 shadow-soft">
    <div className="grid divide-y divide-slate-100 sm:grid-cols-2 sm:divide-x sm:divide-y-0 xl:grid-cols-4">
      {items.map((item) => {
        const Icon = item.icon;
        return (
          <div key={item.label} className="flex items-center gap-3 px-5 py-4">
            <span className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-500">
              <Icon size={16} />
            </span>
            <div className="min-w-0">
              <p className="text-[11px] font-medium text-slate-500 truncate">{item.label}</p>
              <p className="text-lg font-semibold text-slate-900 leading-tight">{item.value}</p>
            </div>
          </div>
        );
      })}
    </div>
  </Card>
);

const AVATAR_TONES = ["bg-sky-100 text-sky-700", "bg-violet-100 text-violet-700", "bg-emerald-100 text-emerald-700", "bg-amber-100 text-amber-800", "bg-rose-100 text-rose-700"];
const UserAvatar = ({ name = "", active = true }) => {
  const initials = String(name).split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]).join("").toUpperCase() || "?";
  const tone = active ? AVATAR_TONES[[...String(name)].reduce((a, c) => a + c.charCodeAt(0), 0) % AVATAR_TONES.length] : "bg-slate-100 text-slate-400";
  return <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-xs font-bold ${tone}`}>{initials}</span>;
};

const StatusBadge = ({ active }) => (
  <span
    className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-semibold ${
      active ? "bg-emerald-50 text-emerald-700" : "bg-slate-200 text-slate-700"
    }`}
  >
    {active ? <FiCheckCircle size={12} /> : <FiXCircle size={12} />}
    {active ? "Activo" : "Inactivo"}
  </span>
);

const ActionConfirmModal = ({ state, onClose, onConfirm, loading }) => {
  if (!state) return null;

  const isActivate = state.nextActive === true;
  return (
    <Modal
      open
      onClose={onClose}
      disableClose={loading}
      title={isActivate ? "Reactivar usuario" : "Desactivar usuario"}
      maxWidth="max-w-md"
    >
      <div className="space-y-4">
        <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 text-sm text-slate-600">
          <p>
            {isActivate
              ? "El usuario volverá a quedar disponible para acceso y operación interna."
              : "El usuario dejará de estar disponible para operación interna, pero conservará su trazabilidad."}
          </p>
          <p className="mt-3 font-semibold text-slate-900">{state.user.fullname || state.user.email}</p>
          <p className="text-xs text-slate-500">{state.user.email}</p>
        </div>

        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="secondary" onClick={onClose} disabled={loading}>
            Cancelar
          </Button>
          <Button variant={isActivate ? "success" : "danger"} onClick={onConfirm} loading={loading}>
            {isActivate ? "Reactivar usuario" : "Desactivar usuario"}
          </Button>
        </div>
      </div>
    </Modal>
  );
};

const Usuarios = () => {
  const reduce = useReducedMotion();
  const { user: currentUser } = useAuth();
  // jefe_ti es la unica forma de registrar (o reiniciar credenciales de) un
  // usuario pasante -- el backend ya lo rechaza con 403 para cualquier otro
  // rol, esto solo evita que un "ti"/"admin_ti" vea la opcion, cargue el
  // formulario y se lleve el error recien al enviar.
  const isJefeTi = ["jefe_ti", "jefe_de_ti"].includes(String(currentUser?.role || "").toLowerCase());
  const [users, setUsers] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [roleOptions, setRoleOptions] = useState(ROLE_OPTIONS);
  const [loading, setLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [modalOpen, setModalOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [roleFilter, setRoleFilter] = useState("all");
  const [departmentFilter, setDepartmentFilter] = useState("all");
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [actionState, setActionState] = useState(null);
  const [actionLoading, setActionLoading] = useState(false);
  const [tempCredentials, setTempCredentials] = useState(null);
  const [resettingPassword, setResettingPassword] = useState(false);
  const [registering, setRegistering] = useState(null);
  const [searchParams, setSearchParams] = useSearchParams();
  const onlyWithoutProfile = searchParams.get("ficha") === "sin";
  const setOnlyWithoutProfile = (value) => {
    const next = new URLSearchParams(searchParams);
    if (value) next.set("ficha", "sin");
    else next.delete("ficha");
    setSearchParams(next, { replace: true });
  };
  const initializedRef = useRef(false);

  useEffect(() => {
    const handler = window.setTimeout(() => setDebouncedSearch(search.trim()), 320);
    return () => window.clearTimeout(handler);
  }, [search]);

  const loadDepartments = useCallback(async () => {
    try {
      const depData = await getDepartments({ include_inactive: true });
      setDepartments(Array.isArray(depData) ? depData : []);
    } catch (error) {
      console.error("Error cargando departamentos:", error);
      toast.error("No se pudo cargar el catálogo de departamentos");
    }
  }, []);

  const loadUsers = useCallback(async () => {
    const initialLoad = !initializedRef.current;
    setErrorMessage("");
    if (initialLoad) setLoading(true);
    else setIsRefreshing(true);

    try {
      const usersData = await getUsers({
        search: debouncedSearch || undefined,
        role: roleFilter !== "all" ? roleFilter : undefined,
        department_id: departmentFilter !== "all" ? departmentFilter : undefined,
        active: statusFilter === "all" ? undefined : statusFilter === "active",
      });
      setUsers(Array.isArray(usersData) ? usersData : []);
      initializedRef.current = true;
    } catch (error) {
      console.error("Error cargando usuarios:", error);
      setErrorMessage("No se pudo cargar la gestión de usuarios. Intenta nuevamente.");
      toast.error("Error al cargar usuarios");
    } finally {
      setLoading(false);
      setIsRefreshing(false);
    }
  }, [debouncedSearch, departmentFilter, roleFilter, statusFilter]);

  const loadRoles = useCallback(async () => {
    try {
      const rolesData = await getUserRoles();
      if (Array.isArray(rolesData) && rolesData.length > 0) {
        setRoleOptions(rolesData);
      }
    } catch (error) {
      console.error("Error cargando roles:", error);
      // Mantener ROLE_OPTIONS como fallback
    }
  }, []);

  useEffect(() => {
    loadDepartments();
    loadRoles();
  }, [loadDepartments, loadRoles]);

  useEffect(() => {
    loadUsers();
  }, [loadUsers]);

  const resetForm = () => {
    setEditing(null);
    setForm(EMPTY_FORM);
  };

  const openModal = (user = null) => {
    if (user) {
      setEditing(user);
      setForm({
        fullname: user.fullname || "",
        email: user.email || "",
        role: user.role || "pendiente",
        department_id: user.department_id ? String(user.department_id) : "",
        google_id: user.google_id || "",
        username: user.username || "",
        account_expires_at: user.account_expires_at ? String(user.account_expires_at).slice(0, 10) : "",
      });
    } else {
      resetForm();
    }
    setModalOpen(true);
  };

  const closeModal = () => {
    if (saving) return;
    setModalOpen(false);
    resetForm();
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (!form.fullname.trim() || !form.email.trim()) {
      toast.error("Nombre completo y correo son obligatorios");
      return;
    }
    const isPasante = form.role === "pasante";
    if (isPasante && !form.account_expires_at) {
      toast.error("La fecha de fin de pasantía es obligatoria para el rol Pasante");
      return;
    }

    setSaving(true);
    try {
      const payload = {
        fullname: form.fullname.trim(),
        email: form.email.trim(),
        role: form.role,
        department_id: form.department_id || null,
        google_id: form.google_id?.trim() || null,
      };
      if (isPasante) {
        payload.username = form.username?.trim() || undefined;
        payload.account_expires_at = form.account_expires_at;
      }

      if (editing) {
        await updateUser(editing.id, payload);
        toast.success("Usuario actualizado correctamente");
      } else {
        const created = await createUser(payload);
        toast.success("Usuario creado correctamente");
        if (created?.temp_password) {
          setTempCredentials({ username: created.username, password: created.temp_password });
        }
      }

      closeModal();
      await loadUsers();
    } catch (error) {
      console.error("Error guardando usuario:", error);
      const message = error?.response?.data?.message || "No se pudo guardar el usuario";
      // ponytail: mensajes de conflicto de identidad (409) son largos y accionables
      // (traen id/correo de la cuenta existente) -- necesitan mas tiempo en pantalla
      // que un error corto generico.
      toast.error(message, error?.response?.status === 409 ? { duration: 9000 } : undefined);
    } finally {
      setSaving(false);
    }
  };

  // Genera una password temporal nueva para un pasante existente (ej. la
  // olvido) -- reusa el mismo backend que el alta (reset_password=true),
  // fuerza must_change_password en el proximo login.
  const handleResetPassword = async () => {
    if (!editing) return;
    setResettingPassword(true);
    try {
      const updated = await updateUser(editing.id, { reset_password: true });
      if (updated?.temp_password) {
        setTempCredentials({ username: updated.username, password: updated.temp_password });
      }
      toast.success("Contraseña temporal generada");
    } catch (error) {
      console.error("Error reiniciando password:", error);
      toast.error(error?.response?.data?.message || "No se pudo reiniciar la contraseña");
    } finally {
      setResettingPassword(false);
    }
  };

  const handleConfirmStatus = async () => {
    if (!actionState) return;
    setActionLoading(true);

    try {
      await updateUser(actionState.user.id, { active: actionState.nextActive });
      toast.success(actionState.nextActive ? "Usuario reactivado" : "Usuario desactivado");
      setActionState(null);
      await loadUsers();
    } catch (error) {
      console.error("Error actualizando estado del usuario:", error);
      toast.error(error?.response?.data?.message || "No se pudo actualizar el estado del usuario");
    } finally {
      setActionLoading(false);
    }
  };

  const hasActiveFilters = Boolean(
    search.trim() || roleFilter !== "all" || departmentFilter !== "all" || statusFilter !== "all" || onlyWithoutProfile
  );

  const pendingRegistration = useMemo(() => users.filter(needsRegistration).length, [users]);

  const visibleUsers = useMemo(
    () => (onlyWithoutProfile ? users.filter(needsRegistration) : users),
    [users, onlyWithoutProfile]
  );

  const clearFilters = () => {
    setSearch("");
    setRoleFilter("all");
    setDepartmentFilter("all");
    setStatusFilter("all");
    setOnlyWithoutProfile(false);
  };

  const summary = useMemo(
    () =>
      visibleUsers.reduce(
        (acc, user) => {
          acc.total += 1;
          if (user.active === false) acc.inactive += 1;
          else acc.active += 1;
          if (user.department_name) acc.withDepartment += 1;
          else acc.withoutDepartment += 1;
          return acc;
        },
        { total: 0, active: 0, inactive: 0, withDepartment: 0, withoutDepartment: 0 }
      ),
    [visibleUsers]
  );

  const departmentFilterOptions = useMemo(
    () => [
      { label: "Todos los departamentos", value: "all" },
      ...departments.map(buildDepartmentOption),
    ],
    [departments]
  );

  const departmentSelectOptions = useMemo(() => {
    const selectedDepartment = departments.find((department) => String(department.id) === String(form.department_id));
    const activeOptions = departments.filter((department) => !isDepartmentInactive(department));
    const merged = [...activeOptions];

    if (selectedDepartment && !merged.some((department) => department.id === selectedDepartment.id)) {
      merged.push(selectedDepartment);
    }

    return [{ label: "Sin asignar", value: "" }, ...merged.map(buildDepartmentOption)];
  }, [departments, form.department_id]);

  return (
    <div className="space-y-5">
      {pendingRegistration > 0 ? (
        <motion.div
          {...fadeUp(reduce, 0)}
          className="flex flex-col gap-3 rounded-2xl border border-blue-100 bg-blue-50 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex items-start gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white text-blue-600">
              <FiZap size={18} />
            </span>
            <div>
              <p className="text-sm font-semibold text-slate-900">
                Te toca: {pendingRegistration} {pendingRegistration === 1 ? "usuario sin ficha" : "usuarios sin ficha"} de colaborador
              </p>
              <p className="text-sm text-slate-600">Entraron a SPI sin pasar por contratación. Regístralos para que Talento Humano complete su ficha.</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setOnlyWithoutProfile(!onlyWithoutProfile)}
            className="min-h-[40px] shrink-0 rounded-xl bg-blue-600 px-4 text-sm font-semibold text-white hover:bg-blue-700 active:scale-[0.97]"
          >
            {onlyWithoutProfile ? "Ver todos" : "Ver pendientes"}
          </button>
        </motion.div>
      ) : null}

      {/* Toolbar: acciones + filtros */}
      <Card className="p-4 shadow-soft sm:p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm font-semibold text-slate-900">Identidades internas</p>
          <div className="flex w-full gap-2 sm:w-auto">
            <Button variant="secondary" leftIcon={FiRefreshCw} onClick={loadUsers} loading={isRefreshing} size="sm" className="flex-1 justify-center sm:flex-none">
              Actualizar
            </Button>
            <Button leftIcon={FiPlus} onClick={() => openModal()} size="sm" className="flex-1 justify-center sm:flex-none">
              Nuevo usuario
            </Button>
          </div>
        </div>

        <div className="mt-4 grid gap-3 lg:grid-cols-[minmax(0,1.6fr)_repeat(3,minmax(0,1fr))]">
          <div className="relative lg:col-start-1 lg:row-start-1">
            <Input
              icon={FiSearch}
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Buscar por nombre, correo o rol"
              containerClassName="mb-0"
              className="min-h-[44px]"
            />
          </div>
          <Select
            value={roleFilter}
            onChange={(event) => setRoleFilter(event.target.value)}
            options={[{ label: "Todos los roles", value: "all" }, ...roleOptions]}
            includePlaceholder={false}
            containerClassName="mb-0"
            className="min-h-[44px]"
          />
          <Select
            value={departmentFilter}
            onChange={(event) => setDepartmentFilter(event.target.value)}
            options={departmentFilterOptions}
            includePlaceholder={false}
            containerClassName="mb-0"
            className="min-h-[44px]"
          />
          <Select
            value={statusFilter}
            onChange={(event) => setStatusFilter(event.target.value)}
            options={[
              { label: "Todos los estados", value: "all" },
              { label: "Activos", value: "active" },
              { label: "Inactivos", value: "inactive" },
            ]}
            includePlaceholder={false}
            containerClassName="mb-0"
            className="min-h-[44px]"
          />
        </div>

        <div className="mt-3 flex items-center justify-between text-sm">
          <span className="inline-flex items-center gap-2 text-xs font-medium text-slate-500">
            <FiFilter size={13} />
            {isRefreshing ? "Actualizando..." : `${summary.total} registro(s)`}
          </span>
          {hasActiveFilters ? (
            <Button variant="ghost" size="sm" onClick={clearFilters}>
              Limpiar filtros
            </Button>
          ) : null}
        </div>
      </Card>

      {/* Métricas */}
      <MetricsStrip
        items={[
          { icon: FiUsers, label: "Usuarios visibles", value: summary.total },
          { icon: FiCheckCircle, label: "Activos", value: summary.active },
          { icon: FiXCircle, label: "Inactivos", value: summary.inactive },
          { icon: FiMail, label: "Con departamento", value: summary.withDepartment },
        ]}
      />

      <section className="rounded-2xl border border-slate-200 bg-white shadow-soft overflow-hidden">
        <div className="flex flex-col gap-2 border-b border-slate-100 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="text-base font-semibold text-slate-900">Listado operativo</h3>
            <p className="text-sm text-slate-500">Cuentas internas con su rol, departamento y estado.</p>
          </div>
          {errorMessage ? (
            <div className="inline-flex items-center gap-2 rounded-full bg-red-50 px-3 py-1 text-xs font-semibold text-red-700">
              <FiAlertCircle size={14} />
              Error de carga
            </div>
          ) : null}
        </div>

        <div className="p-4 sm:p-5">
          {loading ? (
            <div className="grid gap-4">
              {[1, 2, 3].map((item) => (
                <div key={item} className="h-24 animate-pulse rounded-2xl bg-slate-100" />
              ))}
            </div>
          ) : errorMessage ? (
            <EmptyIllustrated
              icon={FiAlertCircle}
              accents={[FiRefreshCw]}
              tone="amber"
              title="No se pudo cargar la gestión de usuarios"
              description="Reintenta la consulta para recuperar la información actual."
              action={<Button variant="secondary" leftIcon={FiRefreshCw} onClick={loadUsers}>Reintentar</Button>}
            />
          ) : visibleUsers.length === 0 ? (
            <EmptyIllustrated
              icon={hasActiveFilters ? FiSearch : FiUsers}
              accents={hasActiveFilters ? [FiFilter] : [FiPlus, FiMail]}
              tone="sky"
              title={hasActiveFilters ? "No hay usuarios que coincidan con los filtros" : "Aún no hay usuarios registrados"}
              description={hasActiveFilters ? "Ajusta la búsqueda o limpia los filtros para ver el listado completo." : "Crea el primer usuario manual para empezar a operar esta consola."}
              action={
                <div className="flex flex-col justify-center gap-2 sm:flex-row">
                  {hasActiveFilters ? (
                    <Button variant="secondary" onClick={clearFilters}>
                      Limpiar filtros
                    </Button>
                  ) : null}
                  <Button leftIcon={FiPlus} onClick={() => openModal()}>Nuevo usuario</Button>
                </div>
              }
            />
          ) : (
            <>
              <div className="hidden overflow-hidden lg:block">
                <div className="overflow-x-auto">
                  <table className="min-w-full divide-y divide-slate-200 text-left">
                    <thead>
                      <tr className="text-xs uppercase tracking-[0.18em] text-slate-400">
                        <th className="px-4 py-3 font-semibold">Usuario</th>
                        <th className="px-4 py-3 font-semibold">Rol</th>
                        <th className="px-4 py-3 font-semibold">Departamento</th>
                        <th className="px-4 py-3 font-semibold">Estado</th>
                        <th className="px-4 py-3 font-semibold">Alta</th>
                        <th className="px-4 py-3 text-right font-semibold">Acciones</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-sm text-slate-600">
                      {visibleUsers.map((user, index) => {
                        const isActive = user.active !== false;
                        return (
                          <motion.tr key={user.id} {...fadeUp(reduce, Math.min(index, 10))} className="transition-colors hover:bg-slate-50">
                            <td className="px-4 py-4">
                              <div className="flex items-start gap-3">
                                <UserAvatar name={user.fullname || user.email} active={isActive} />
                                <div>
                                  <p className="font-semibold text-slate-900">{user.fullname || "Sin nombre"}</p>
                                  <p className="text-xs text-slate-500">{user.email}</p>
                                  {needsRegistration(user) ? (
                                    <span className="mt-1 inline-flex rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-amber-700">Sin ficha de colaborador</span>
                                  ) : null}
                                </div>
                              </div>
                            </td>
                            <td className="px-4 py-4 font-medium text-slate-700">{getRoleLabel(user.role)}</td>
                            <td className="px-4 py-4">
                              <div className="text-slate-700">{user.department_name || "Sin asignar"}</div>
                              {user.google_id ? <div className="text-xs text-slate-400">Google ID: {user.google_id}</div> : null}
                            </td>
                            <td className="px-4 py-4">
                              <StatusBadge active={isActive} />
                            </td>
                            <td className="px-4 py-4 text-slate-500">{formatDate(user.created_at)}</td>
                            <td className="px-4 py-4">
                              <div className="flex justify-end gap-2">
                                {needsRegistration(user) ? (
                                  <Button size="sm" leftIcon={FiUserPlus} onClick={() => setRegistering(user)}>
                                    Registrar
                                  </Button>
                                ) : null}
                                <Button variant="secondary" size="sm" leftIcon={FiEdit2} onClick={() => openModal(user)}>
                                  Editar
                                </Button>
                                <Button
                                  variant={isActive ? "danger" : "success"}
                                  size="sm"
                                  leftIcon={isActive ? FiXCircle : FiRotateCcw}
                                  onClick={() => setActionState({ user, nextActive: !isActive })}
                                >
                                  {isActive ? "Desactivar" : "Reactivar"}
                                </Button>
                              </div>
                            </td>
                          </motion.tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="grid gap-4 lg:hidden">
                {visibleUsers.map((user) => {
                  const isActive = user.active !== false;
                  return (
                    <Card
                      key={user.id}
                      className={`rounded-2xl border p-4 shadow-soft ${
                        isActive ? "border-slate-100 bg-white" : "border-slate-200 bg-slate-50"
                      }`}
                    >
                      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                        <div className="min-w-0 space-y-2">
                          <div className="flex items-center gap-2">
                            <span className="inline-flex rounded-full bg-blue-50 px-3 py-1 text-xs font-semibold text-blue-700">
                              {getRoleLabel(user.role)}
                            </span>
                            <StatusBadge active={isActive} />
                          </div>
                          {needsRegistration(user) ? (
                            <span className="inline-flex rounded-full bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-700">Sin ficha de colaborador</span>
                          ) : null}
                          <div>
                            <p className="text-lg font-bold text-slate-900">{user.fullname || "Sin nombre"}</p>
                            <p className="break-all text-sm text-slate-500">{user.email}</p>
                          </div>
                        </div>
                        <div className="grid gap-2 sm:min-w-[220px]">
                          <div className="rounded-2xl bg-slate-50 px-3 py-2">
                            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-400">Departamento</p>
                            <p className="mt-1 text-sm font-medium text-slate-800">{user.department_name || "Sin asignar"}</p>
                          </div>
                          <div className="rounded-2xl bg-slate-50 px-3 py-2">
                            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-400">Alta</p>
                            <p className="mt-1 text-sm font-medium text-slate-800">{formatDate(user.created_at)}</p>
                          </div>
                        </div>
                      </div>

                      {user.google_id ? (
                        <div className="mt-4 rounded-2xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-500">
                          Google ID: <span className="font-medium text-slate-700">{user.google_id}</span>
                        </div>
                      ) : null}

                      <div className="mt-4 grid gap-2 sm:grid-cols-2">
                        {needsRegistration(user) ? (
                          <Button leftIcon={FiUserPlus} className="justify-center sm:col-span-2" onClick={() => setRegistering(user)}>
                            Registrar como colaborador
                          </Button>
                        ) : null}
                        <Button variant="secondary" leftIcon={FiEdit2} className="justify-center" onClick={() => openModal(user)}>
                          Editar
                        </Button>
                        <Button
                          variant={isActive ? "danger" : "success"}
                          leftIcon={isActive ? FiXCircle : FiRotateCcw}
                          className="justify-center"
                          onClick={() => setActionState({ user, nextActive: !isActive })}
                        >
                          {isActive ? "Desactivar" : "Reactivar"}
                        </Button>
                      </div>
                    </Card>
                  );
                })}
              </div>
            </>
          )}
        </div>
      </section>

      <RegisterCollaboratorModal
        user={registering}
        roleOptions={roleOptions}
        canAssignPasante={isJefeTi}
        onClose={() => setRegistering(null)}
        onDone={(name) => {
          setRegistering(null);
          toast.success(`${name} quedó registrado. Talento Humano completará su ficha.`);
          loadUsers();
        }}
      />

      <Modal
        open={modalOpen}
        onClose={closeModal}
        disableClose={saving}
        title={editing ? "Editar usuario" : "Nuevo usuario"}
        maxWidth="max-w-2xl"
      >
        <form onSubmit={handleSubmit} className="space-y-6">
          <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 text-sm text-slate-600">
            Define identidad base, rol operativo y asignación estructural. El correo será el identificador
            principal para uso interno.
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <Input
              label="Nombre completo"
              value={form.fullname}
              onChange={(event) => setForm((current) => ({ ...current, fullname: event.target.value }))}
              placeholder="Ej. María Pérez"
              containerClassName="mb-0"
              autoFocus
              required
            />
            <Input
              label="Correo"
              type="email"
              value={form.email}
              onChange={(event) => setForm((current) => ({ ...current, email: event.target.value }))}
              placeholder="usuario@fam-project.com"
              containerClassName="mb-0"
              required
            />
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <Select
              label="Rol"
              value={form.role}
              onChange={(event) => setForm((current) => ({ ...current, role: event.target.value }))}
              options={isJefeTi || form.role === "pasante" ? roleOptions : roleOptions.filter((option) => option.value !== "pasante")}
              includePlaceholder={false}
              containerClassName="mb-0"
            />
            <Select
              label="Departamento"
              value={form.department_id}
              onChange={(event) => setForm((current) => ({ ...current, department_id: event.target.value }))}
              options={departmentSelectOptions}
              includePlaceholder={false}
              containerClassName="mb-0"
            />
          </div>

          {form.role === "pasante" ? (
            <div className="space-y-4 rounded-2xl border border-amber-200 bg-amber-50 p-4">
              <p className="text-sm text-amber-800">
                Los pasantes no tienen cuenta Google corporativa — inician sesión con usuario y contraseña
                propia. La contraseña temporal se genera automáticamente y solo se muestra una vez.
                {!isJefeTi ? " Solo Jefe TI puede registrar pasantes o reiniciar su contraseña." : ""}
              </p>
              <div className="grid gap-4 md:grid-cols-2">
                <Input
                  label="Usuario (opcional)"
                  value={form.username}
                  onChange={(event) => setForm((current) => ({ ...current, username: event.target.value }))}
                  placeholder="Se genera automático si se deja vacío"
                  containerClassName="mb-0"
                  disabled={!isJefeTi}
                />
                <Input
                  label="Fin de pasantía"
                  type="date"
                  value={form.account_expires_at}
                  onChange={(event) => setForm((current) => ({ ...current, account_expires_at: event.target.value }))}
                  containerClassName="mb-0"
                  required
                  disabled={!isJefeTi}
                />
              </div>
              {editing && isJefeTi ? (
                <Button type="button" variant="secondary" loading={resettingPassword} onClick={handleResetPassword}>
                  Restablecer contraseña
                </Button>
              ) : null}
            </div>
          ) : null}

          <Input
            label="Google ID"
            value={form.google_id}
            onChange={(event) => setForm((current) => ({ ...current, google_id: event.target.value }))}
            placeholder="Identificador de Google Workspace"
            containerClassName="mb-0"
          />

          <div className="flex flex-col-reverse gap-2 border-t border-slate-200 pt-4 sm:flex-row sm:justify-end">
            <Button type="button" variant="secondary" onClick={closeModal} disabled={saving}>
              Cancelar
            </Button>
            <Button type="submit" loading={saving}>
              {editing ? "Guardar cambios" : "Crear usuario"}
            </Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(tempCredentials)}
        onClose={() => setTempCredentials(null)}
        title="Credenciales temporales del pasante"
        maxWidth="max-w-md"
      >
        <div className="space-y-4">
          <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
            Copia y entrega estas credenciales al pasante ahora — la contraseña no se puede volver a
            consultar después de cerrar esta ventana. Deberá cambiarla en su primer inicio de sesión.
          </div>
          <div className="space-y-2">
            <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">Usuario</p>
              <p className="font-mono text-sm text-slate-800">{tempCredentials?.username}</p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">Contraseña temporal</p>
              <p className="font-mono text-sm text-slate-800">{tempCredentials?.password}</p>
            </div>
          </div>
          <div className="flex justify-end">
            <Button type="button" onClick={() => setTempCredentials(null)}>Entendido</Button>
          </div>
        </div>
      </Modal>

      <ActionConfirmModal
        state={actionState}
        onClose={() => !actionLoading && setActionState(null)}
        onConfirm={handleConfirmStatus}
        loading={actionLoading}
      />
    </div>
  );
};

export default Usuarios;