import { createContext, useContext } from 'react';

export const Ctx = createContext(null);
export const useApp = () => useContext(Ctx);

export const puedeVerificar = (u) => u && (u.rol === 'verificador' || u.rol === 'admin');
export const puedeAprobar = (u) => u && (u.rol === 'aprobador_final' || u.rol === 'admin');
