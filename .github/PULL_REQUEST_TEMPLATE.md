## Summary

<!-- What changed and why. -->

## How to test

```sh
npm ci --ignore-scripts
npm run lint
npm run typecheck
npm test
npm run build
```

## Checklist

- [ ] No real conversations, vault exports, credentials, tokens, or private server addresses
- [ ] No signing keys, model files, or built APKs
- [ ] External error reporting stays off by default
