import React from "react";
import "@testing-library/jest-dom";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { uploadViaticosMonthTxt } from "../../../../core/api/viaticosApi";
import { useUI } from "../../../../core/ui/UIContext";
import MonthTxtUpload from "./MonthTxtUpload";

jest.mock("../../../../core/api/viaticosApi", () => ({
  uploadViaticosMonthTxt: jest.fn(),
}));

jest.mock("../../../../core/ui/UIContext", () => ({
  useUI: jest.fn(),
}));

describe("MonthTxtUpload", () => {
  const showToast = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
    useUI.mockReturnValue({ showToast });
  });

  it("sube el TXT una sola vez y muestra como se repartio", async () => {
    const onIngested = jest.fn();
    const summary = {
      asignadas: 3,
      duplicadas: 1,
      descartadas: 1,
      pendientes: 0,
      ignoradas: 0,
      por_viatico: { 12: 2, 15: 1 },
    };
    uploadViaticosMonthTxt.mockResolvedValue(summary);
    render(<MonthTxtUpload onIngested={onIngested} />);
    const file = new File(["contenido"], "RUC_Recibidos.txt", { type: "text/plain" });
    file.text = jest.fn().mockResolvedValue("contenido");

    fireEvent.change(screen.getByLabelText("Archivo TXT mensual"), { target: { files: [file] } });

    await waitFor(() => expect(uploadViaticosMonthTxt).toHaveBeenCalledWith("contenido"));
    expect(await screen.findByText("3 en 2 salidas")).toBeInTheDocument();
    expect(screen.getByText("1 ya estaban")).toBeInTheDocument();
    expect(onIngested).toHaveBeenCalledWith(summary);
  });

  it("informa el error sin marcar la carga como completada", async () => {
    uploadViaticosMonthTxt.mockRejectedValue({ response: { data: { message: "TXT invalido" } } });
    render(<MonthTxtUpload />);
    const file = new File(["contenido"], "facturas.txt", { type: "text/plain" });
    file.text = jest.fn().mockResolvedValue("contenido");

    fireEvent.change(screen.getByLabelText("Archivo TXT mensual"), { target: { files: [file] } });

    await waitFor(() => expect(showToast).toHaveBeenCalledWith("TXT invalido", "error"));
    expect(screen.queryByText(/en \d+ salidas?/)).not.toBeInTheDocument();
  });
});
