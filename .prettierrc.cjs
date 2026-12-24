module.exports = {
  trailingComma: 'es5',
  semi: true,
  bracketSpacing: true,
  singleQuote: true,
  plugins: ['prettier-plugin-tailwindcss'],
  // Tailwind 4 has no JS config; the plugin reads the theme from the CSS entry
  tailwindStylesheet: './src/styles/index.css',
};
