import React from "react";
import "@testing-library/jest-dom";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { deleteViaticoInvoice, listViaticoInvoices } from "../../../../core/api/viaticosApi";
import { useUI } from "../../../../core/ui/UIContext";
import TripInvoiceReview from "./TripInvoiceReview";

jest.mock("../../../../core/api/viaticosApi", () => ({
  deleteViaticoInvoice: jest.fn(),
  listViaticoInvoices: jest.fn(),
  setViaticoInvoiceCategory: jest.fn(),
}));

jest.mock("../../../../core/ui/UIContext", () => ({
  useUI: jest.fn(),
}));

describe("TripInvoiceReview", () => {
  const showToast = jest.fn();
  const invoice = {
    id: 91,
    allowance_id: 12,
    supplier_ruc: "1790012345001",
    supplier_name: "Proveedor ajeno",
    issue_date: "2026-10-20",
    total: 18.5,
    category: "",
  };

  beforeEach(() => {
    jest.clearAllMocks();
    useUI.mockReturnValue({ showToast });
  });

  it("elimina una factura incorrecta y recarga la salida", async () => {
    listViaticoInvoices
      .mockResolvedValueOnce([invoice])
      .mockResolvedValueOnce([]);
    deleteViaticoInvoice.mockResolvedValue({ deleted: true, id: invoice.id });

    render(
      <TripInvoiceReview
        allowances={[{ id: 12, city: "Ambato", visit_date: "2026-10-20" }]}
      />
    );

    const removeButton = await screen.findByRole("button", { name: "Eliminar factura de Proveedor ajeno" });
    fireEvent.click(removeButton);

    const dialog = await screen.findByRole("dialog", { name: "Eliminar factura" });
    expect(dialog.textContent).toMatch(/no se volverá a asignar automáticamente/);
    fireEvent.click(within(dialog).getByRole("button", { name: "Eliminar factura" }));
    await waitFor(() => expect(deleteViaticoInvoice).toHaveBeenCalledWith(invoice.id));
    expect(showToast).toHaveBeenCalledWith("Factura eliminada del viático", "success");
    expect(await screen.findByText("Sin facturas en esta salida.")).toBeInTheDocument();
  });

  it("muestra la identificación tributaria y la razón social del proveedor", async () => {
    listViaticoInvoices.mockResolvedValue([invoice]);

    render(
      <TripInvoiceReview
        allowances={[{ id: 12, city: "Ambato", visit_date: "2026-10-20" }]}
      />
    );

    expect(await screen.findByText("Razón social")).toBeInTheDocument();
    expect(screen.getByText("Proveedor ajeno")).toBeInTheDocument();
    expect(screen.getByText("RUC / identificación tributaria")).toBeInTheDocument();
    expect(screen.getByText("1790012345001")).toBeInTheDocument();
  });
});
