# Reference documents (copied, not edited)

The five `.graphql` files here are byte-for-byte copies of
`services/store/thor-bff/src/graphql/storefront/*.graphql` in the repository
`flisk-sh/flisk-thor-storefront`, at commit `a3cb11bd241e2cf8bb9cfa92707ae249a6510ae0`.

They are the Storefront documents that repository's `thor-bff` sends to Thor. `src/thor-documents.js` carries the same text and
`test/shop-thor-parity.test.js` fails if the two ever differ. To move to a newer reference commit, copy the files again, change the commit
above and in `src/thor-documents.js`, and read the diff.

No secret, token, store id or project slug is in these files. `answers.json` is NOT recorded from a real store: it is a hand-made answer
with the shape the documents select, with invented values.
