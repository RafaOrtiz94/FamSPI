import React, { useEffect, useMemo, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { FiGrid, FiKey, FiShield, FiUsers } from "react-icons/fi";
import { AnimatedTabs, PageHero } from "../components/ui/ThKit";

import Usuarios from "./Usuarios";
import Departamentos from "./Departamentos";

const ADMIN_TABS = [
  {
    key: "usuarios",
    path: "/dashboard/talento-humano/usuarios",
    label: "Usuarios",
    icon: FiUsers,
  },
  {
    key: "departamentos",
    path: "/dashboard/talento-humano/departamentos",
    label: "Departamentos",
    icon: FiGrid,
  },
];

const normalizeTab = (value) => {
  const normalized = String(value || "").trim().toLowerCase();
  return ADMIN_TABS.some((tab) => tab.key === normalized) ? normalized : "usuarios";
};

const PeopleAdminHub = ({ initialTab = "usuarios" }) => {
  const navigate = useNavigate();
  const location = useLocation();
  const normalizedInitialTab = useMemo(() => normalizeTab(initialTab), [initialTab]);
  const [activeTab, setActiveTab] = useState(normalizedInitialTab);
  const reduce = useReducedMotion();

  useEffect(() => {
    setActiveTab(normalizedInitialTab);
  }, [normalizedInitialTab]);

  const handleChangeTab = (key) => {
    const targetTab = ADMIN_TABS.find((tab) => tab.key === key) || ADMIN_TABS[0];
    if (location.pathname !== targetTab.path) {
      navigate(targetTab.path);
      return;
    }
    setActiveTab(targetTab.key);
  };

  return (
    <div className="space-y-5">
      <PageHero
        title="Usuarios y departamentos"
        subtitle="Administra las cuentas internas y la estructura organizacional desde una sola consola."
        icon={FiUsers}
        accents={[FiShield, FiGrid, FiKey]}
      />
      <AnimatedTabs tabs={ADMIN_TABS} active={activeTab} onChange={handleChangeTab} layoutId="people-admin-tabs" />
      <AnimatePresence mode="wait">
        <motion.div
          key={activeTab}
          initial={reduce ? false : { opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={reduce ? undefined : { opacity: 0, y: -8 }}
          transition={{ duration: 0.2 }}
        >
          {activeTab === "usuarios" ? <Usuarios /> : <Departamentos />}
        </motion.div>
      </AnimatePresence>
    </div>
  );
};

export default PeopleAdminHub;
