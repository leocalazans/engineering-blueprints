/**
 * Tipos JSX dos elementos do AETHER usados neste template.
 *
 * Só declaramos os elementos em uso — ao usar outro componente, confira os
 * atributos no manifest do pacote (`aether-ds/manifest`) e adicione a entrada
 * aqui. Não invente variante que não existe lá.
 */
import type { DetailedHTMLProps, HTMLAttributes } from "react";

type AetProps = DetailedHTMLProps<HTMLAttributes<HTMLElement>, HTMLElement>;

declare module "react" {
  namespace JSX {
    interface IntrinsicElements {
      "aet-alert": AetProps & {
        variant?: "info" | "success" | "warning" | "danger";
        title?: string;
        dismissible?: boolean;
      };
      "aet-badge": AetProps & {
        variant?:
          "neutral" | "accent" | "success" | "warning" | "danger" | "info";
        dot?: boolean;
      };
      "aet-button": AetProps & {
        variant?: "primary" | "secondary" | "ghost" | "danger";
        size?: "sm" | "md" | "lg";
        type?: "button" | "submit" | "reset";
        disabled?: boolean;
        loading?: boolean;
        name?: string;
        value?: string;
      };
      "aet-card": AetProps & {
        elevated?: boolean;
        interactive?: boolean;
      };
      "aet-spinner": AetProps & {
        label?: string;
        size?: "sm" | "md" | "lg";
        variant?: "accent" | "neutral" | "success" | "warning" | "danger";
      };
    }
  }
}
