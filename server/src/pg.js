// 便于仓库脚本复用 server 的 pg 依赖（根目录脚本无法直接解析 server 的 node_modules）。
export { Pool, Client } from 'pg'
export { default } from 'pg'
