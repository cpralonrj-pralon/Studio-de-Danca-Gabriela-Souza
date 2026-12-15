import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = [
  ...nextVitals,
  ...nextTs,
  {
    ignores: [
      ".next/**",
      ".next-dev/**",
      "node_modules/**",
      "apresentacao/**",
      "DOCUMENTACAO/**",
      "docs/**",
      "supabase/**",
    ],
  },
];

export default eslintConfig;
