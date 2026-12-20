import React from "react";
import { useSearchParams } from "react-router-dom";
import GmailContextCommunications from "../core/ui/widgets/GmailContextCommunications";

// Página completa (antes era una ventana flotante sobre una pantalla vacía).
export default function GmailContextPage() {
  const [searchParams] = useSearchParams();
  return <GmailContextCommunications initialCommunicationId={searchParams.get("communication_id")} />;
}
