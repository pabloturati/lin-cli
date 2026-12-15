// Typed GraphQL documents (research 13, section 2): `npm run codegen` validates every graphql(`...`) call in src/
// against the pinned schema and writes src/gql/. The output is committed, so builds and tests never need this step.
import type { CodegenConfig } from "@graphql-codegen/cli";

const config: CodegenConfig = {
  schema: "./schema/linear.graphql",
  documents: ["src/**/*.ts", "!src/gql/**"],
  // Only graphql(`...`) calls are documents. Plain /* GraphQL */ strings (still used on other branches and by
  // `lin api`) are left alone, so they can't break generation.
  pluckConfig: { gqlMagicComment: "lin-codegen-off", globalGqlIdentifierName: ["graphql"] },
  ignoreNoDocuments: false,
  generates: {
    "./src/gql/": {
      preset: "client",
      presetConfig: { fragmentMasking: false },
      config: {
        documentMode: "string",
        useTypeImports: true,
        enumsAsTypes: true,
        skipTypename: true,
        onlyOperationTypes: true,
        avoidOptionals: false,
        scalars: {
          DateTime: "string",
          DateTimeOrDuration: "string",
          Duration: "string",
          JSON: "unknown",
          JSONObject: "Record<string, unknown>",
          TimelessDate: "string",
          TimelessDateOrDuration: "string",
          UUID: "string",
        },
      },
    },
  },
};

export default config;
