/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  swcMinify: false,
  webpack: (config, { isServer, webpack, dev }) => {
    config.resolve.alias.canvas = false;
    
    // PDF.jsをbabel-loaderでCommonJSに変換
    // type: 'javascript/auto'でWebpackのESM処理を無効化し、babel-loaderで処理
    config.module.rules.unshift({
      test: /\.m?js$/,
      include: /node_modules[\/\\]pdfjs-dist/,
      type: 'javascript/auto',
      use: {
        loader: 'babel-loader',
        options: {
          presets: [
            ['@babel/preset-env', {
              modules: 'commonjs',
            }],
          ],
          cacheDirectory: true,
        },
      },
    });
    
    // Web Workerのサポート
    if (!isServer) {
      config.output.globalObject = 'self';
      config.resolve.fallback = {
        ...config.resolve.fallback,
        fs: false,
      };
    }
    
    // pdfjs-distの動的依存関係ワーニングを抑制
    config.ignoreWarnings = [
      ...(config.ignoreWarnings || []),
      {
        module: /pdfjs-dist/,
        message: /Critical dependency/,
      },
    ];
    
    return config;
  },
}

module.exports = nextConfig

