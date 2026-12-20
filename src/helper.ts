import { select } from '@inquirer/prompts';
import axios, { AxiosInstance, AxiosRequestConfig } from 'axios';
import { sha256 } from '@noble/hashes/sha2';
import { base58 } from '@scure/base';
import { secp256k1 } from '@noble/curves/secp256k1';
import { Database } from 'better-sqlite3';
import DatabaseInstance = require('better-sqlite3');
import { SocksProxyAgent } from 'socks-proxy-agent';
import { aes256gcmDecode, aes256gcmEncode } from './aes';
import { Blockchain } from './chain/blockchain';
import { Bitcoin } from './chain/bitcoin';
import { BitcoinCash } from './chain/bitcoin-cash';
import { Ethereum } from './chain/ethereum';
import { EthereumClassic } from './chain/ethereum-classic';
import { Dogecoin } from './chain/dogecoin';
import { Polygon } from './chain/polygon';
import { Litecoin } from './chain/litecoin';
import { Monero } from './chain/monero';
import { Dash } from './chain/dash';
import { Tron } from './chain/tron';
import { HyperEvm } from './chain/hyper-evm';
import { BitcoinBlake2B } from './chain/bitcoin-blake2b';

export class Helper {

    api!: AxiosInstance;
    chainRegistry: Blockchain[] = [];
    DB_FILE = 'acc.db';
    TX_FILE = 'tx';
    SIG_TX_FILE = 'sigtx';
    COST_NAME = 'cost';
    XMR_NAME = 'xmr';
    db!: Database;

    constructor() {
        this.chainRegistry.push(new Bitcoin(this));
        this.chainRegistry.push(new BitcoinBlake2B(this));
        this.chainRegistry.push(new Ethereum(this));
        this.chainRegistry.push(new HyperEvm(this));
        this.chainRegistry.push(new Polygon(this));
        this.chainRegistry.push(new Litecoin(this));
        this.chainRegistry.push(new Dogecoin(this));
        this.chainRegistry.push(new BitcoinCash(this));
        this.chainRegistry.push(new EthereumClassic(this));
        this.chainRegistry.push(new Dash(this));
        this.chainRegistry.push(new Monero(this));
        this.chainRegistry.push(new Tron(this));
    }

    async initResource(): Promise<void> {
        // init db
        const fs = require('fs');
        if (fs.existsSync(this.DB_FILE)) {
            this.db = new DatabaseInstance(this.DB_FILE);
        }

        // init network
        const config: AxiosRequestConfig = {};
        config.headers = {
            'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
            'Content-Type': 'application/json'
        };
        config.validateStatus = () => true;

        if (process.env.APP_STAGE !== 'prd') {
            const agent = new SocksProxyAgent('socks5h://127.0.0.1:1080');
            config.httpAgent = agent;
            config.httpsAgent = agent;
        }

        this.api = axios.create(config);
    }

    isFloat(value: string): boolean {
        value = value.trim();
        const num = Number(value);
        return !isNaN(num) && isFinite(num);
    }

    isInteger(value: string): boolean {
        value = value.trim();
        const num = Number(value);
        return !isNaN(num) && Number.isInteger(num);
    }

    async chooseChain(): Promise<Blockchain> {
        const blockchain: Blockchain = await select({
            message: 'Choose Blockchain: ', choices: this.chainRegistry.map(t => {
                return { value: t, name: t.chain };
            })
        });

        console.log('----------------------------------');
        console.log(`Current Blockchain is: [${blockchain.chain}]`);
        console.log('----------------------------------');

        return blockchain;
    }

    getBlockchain(token: string): Blockchain {
        return this.chainRegistry.find(c => c.token === token)!;
    }

    getAllAccounts(): any {
        const stmt = this.db.prepare('select * from t_account');
        const accounts = stmt.all() as { pub_key: string, name: string }[];
        for (const acc of accounts) {
            acc['pub_key'] = aes256gcmDecode(Buffer.from(acc['pub_key'], 'hex'), acc['name']).toString('utf8');
        }
        return accounts;
    }

    aggAllAccounts(): any[] {
        const stmt = this.db.prepare('select sum(a.balance) balance, a.name, b.token from t_address a inner join t_account b on a.name = b.name group by a.name');
        return stmt.all();
    }

    aggAllTokens(): any[] {
        const stmt = this.db.prepare('select sum(balance) balance, name, contract, symbol from t_token group by name, contract');
        return stmt.all();
    }

    addAccount(name: string, pubKey: string, token: string): void {
        const stmt = this.db.prepare('insert into t_account (name, pub_key, token) values (?, ?, ?)');
        pubKey = aes256gcmEncode(Buffer.from(pubKey, 'utf8'), name).toString('hex');
        stmt.run(name, pubKey, token);
    }

    deleteAccount(name: string): void {
        const stmt = this.db.prepare('delete from t_account where name = ?');
        stmt.run(name);
    }

    getCost(): number {
        return this.getSpecialValue(this.COST_NAME);
    }

    getXmr(): number {
        return this.getSpecialValue(this.XMR_NAME);
    }

    private getSpecialValue(name: string) : number {
        const stmt = this.db.prepare('select balance from t_address where name = ?');
        const obj = stmt.get(name) as { balance: number };
        let value: number;
        if (!obj) {
            const stmtInsert = this.db.prepare('insert into t_address (name, idx, balance) values (?, ?, ?)');
            stmtInsert.run(name, 0, 0);
            value = 0;
        } else {
            value = obj['balance'];
        }
        return Number(value);
    }

    updateCost(value: number, append: boolean): void {
        const sql = append ? 'update t_address set balance = balance + ? where name = ?' : 'update t_address set balance = ? where name = ?';
        const stmt = this.db.prepare(sql);
        stmt.run(value, this.COST_NAME);
    }

    updateXmr(value: number): void {
        const sql = 'update t_address set balance = ? where name = ?';
        const stmt = this.db.prepare(sql);
        stmt.run(value, this.XMR_NAME);
    }

    getUsingAddresses(accountName: string): any {
        const stmt = this.db.prepare('select * from t_address where name = ? and balance > ?');
        return stmt.all(accountName, 0);
    }

    clearToken(accountName: string, i: string): void {
        // remove all current tokens
        const stmt = this.db.prepare('delete from t_token where name = ? and idx = ?');
        stmt.run(accountName, Number(i));
    }

    updateToken(accountName: string, i: string, contract: string, value: string, tokenName: string): void {
        if (Number(value) > 0) {
            const stmt = this.db.prepare('insert into t_token (name, idx, contract, balance, symbol) VALUES (?, ?, ?, ?, ?) ON CONFLICT(name, idx, contract) DO UPDATE SET balance = excluded.balance');
            stmt.run(accountName, Number(i), contract, value, tokenName);
        }
    }

    updateDb(accountName: string, i: string, value: string): void {
        if (Number(value) === 0) {
            const stmt = this.db.prepare('delete from t_address where name = ? and idx = ?');
            stmt.run(accountName, Number(i));
        } else {
            const stmt = this.db.prepare('insert into t_address (name, idx, balance) VALUES (?, ?, ?) ON CONFLICT(name, idx) DO UPDATE SET balance = excluded.balance');
            stmt.run(accountName, Number(i), value);
        }
    }

    validateAmount(value: string, remainAmt: string): boolean {
        return this.isFloat(value) && this.decimalToBigInt(value, 18) <= this.decimalToBigInt(remainAmt, 18);
    }

    destroy(): void {
        this.db.close();
    }

    // Double SHA-256
    hash256(hex: string): string {
        const doubleSha = sha256(sha256(Buffer.from(hex, 'hex')));
        return Buffer.from(doubleSha).toString('hex');
    }

    // Convert numbers to big-endian and little-endian byte orders
    hexToLE(hex: string): string {
        if (hex.length % 2 !== 0) {
            throw new Error('Hex string must have an even length');
        }

        const bytes = hex.match(/.{2}/g); // Split into byte pairs
        if (!bytes) return '';

        return bytes.reverse().join('');
    }

    // Convert to compact size of a number
    getCompactSize(i: number): string {
        // convert integer to a hex string with the correct prefix depending on the size of the integer
        if (i <= 252) {
            return this.hexToLE(i.toString(16).padStart(2, '0'));
        } else if (i > 252 && i <= 65535) {
            return `fd${this.hexToLE(i.toString(16).padStart(4, '0'))}`;
        } else if (i > 65535 && i <= 4294967295) {
            return `fe${this.hexToLE(i.toString(16).padStart(8, '0'))}`;
        } else if (i > 4294967295 && i <= 18446744073709551615n) {
            return `ff${this.hexToLE(i.toString(16).padStart(16, '0'))}`;
        }
        return '';
    }

    // Convert big int value to uint8array
    bigintToUint8Array(bn: bigint): Uint8Array {
        const bytes: number[] = [];

        let v = bn;
        while (v > 0n) {
            bytes.push(Number(v & 0xffn));
            v >>= 8n;
        }

        const result = new Uint8Array(bytes);
        return result.reverse();
    }

    // Convert uint8array to big int value
    uint8ArrayToBigInt(bytes: Uint8Array): bigint {
        let result = 0n;
        for (const byte of bytes) {
            result = (result << 8n) + BigInt(byte);
        }
        return result;
    }

    // format output with color
    print(color: string, text: string): void {
        console.log(`\x1b[38;5;${color}m${text}\x1b[0m`);
    }

    // decompress a compressed public key
    decompressPublicKey(compressed: Uint8Array): Uint8Array {
        const point = secp256k1.Point.fromBytes(compressed);
        return point.toBytes(false);
    }

    strip0x(s: string): string {
        return s.startsWith('0x') ? s.slice(2) : s;
    }

    // bs58check implementation
    bs58Enc(hashHex: string): string {
        // double sha256
        const hash256 = this.hash256(hashHex);
        // first 4 bytes is the checksum
        const checksum = hash256.substring(0, 8);
        // calculate the bigint
        const decimal = BigInt('0x' + hashHex + checksum);
        return base58.encode(this.bigintToUint8Array(decimal));
    }

    bs58Dec(address: string): string {
        const val = base58.decode(address);
        const decimal = this.uint8ArrayToBigInt(val);
        const hex = decimal.toString(16);
        return hex.slice(0, -8);
    }

    bigIntDivide(a: bigint, b: bigint): string {
        const decimals = b.toString().length - 1;
        return (
            a / b +
            '.' +
            (a % b).toString().padStart(decimals, '0')
        );
    }

    bigIntMultiply(decimalStr: string, a: bigint): bigint {
        const [intPart, fracPart = ''] = decimalStr.split('.');
        const scale = 10n ** BigInt(fracPart.length);

        const decimalBigInt =
            BigInt(intPart + fracPart);   // '0' + '21222' → 21222n

        return (decimalBigInt * a) / scale;
    }

    decimalToBigInt(value: string, decimals: number): bigint {
        const [i, d = ''] = value.split('.');
        return BigInt(i + d.padEnd(decimals, '0'));
    }

    sleep(ms: number): Promise<void> {
        return new Promise(resolve => setTimeout(resolve, ms));
    }

    async getTotalBalance(): Promise<void> {
        // primitive coin price
        const coinMap = new Map<string, string>();
        coinMap.set('BTC', 'bitcoin');
        coinMap.set('BCH', 'bitcoin-cash');
        coinMap.set('LTC', 'litecoin');
        coinMap.set('DASH', 'dash');
        coinMap.set('DOGE', 'dogecoin');
        coinMap.set('ETH', 'ethereum');
        coinMap.set('ETC', 'ethereum-classic');
        coinMap.set('POL', 'polygon-ecosystem-token');
        coinMap.set('XMR', 'monero');
        coinMap.set('TRX', 'tron');
        coinMap.set('HYPE', 'hyperliquid');
        coinMap.set('USDT', 'tether');
        coinMap.set('USDC', 'usd-coin');
        coinMap.set('USDS', 'usds');
        coinMap.set('DAI', 'dai');

        const coinIds = [...coinMap.values()];

        const resp = await this.api.get(`https://api.coingecko.com/api/v3/simple/price?ids=${coinIds.join(',')}&vs_currencies=usd`);
        const rates = resp.data;

        let total = 0;
        let btcPrice = rates['bitcoin']['usd'];

        const rows = this.aggAllAccounts();
        const xmr = this.getXmr();
        rows.push({'token': 'XMR', 'name': 'xmr', balance: xmr});
        const tokens = this.aggAllTokens();
        console.log(`-----------Total Assets-------------------`);
        rows.forEach(row => {
            const blockchain = this.getBlockchain(row['token']);
            const balance = row['balance'];
            const accName = row['name'];
            // check if have price or not
            const mapName = coinMap.get(blockchain.token);
            if (mapName) {
                const price = rates[mapName]['usd'];
                const amount = (balance * price).toFixed(2);
                total += Number(amount);
                this.print(blockchain.color, `|${blockchain.chain}|${accName}|${blockchain.token}|${balance}|${price}|${amount}`);
                tokens.filter(t => t['name'] === accName).forEach(t => {
                    const coinStr = coinMap.get(t['symbol']);
                    const tokenPrice = coinStr ? rates[coinStr]['usd'] : 0;
                    const tokenAmount = (t['balance'] * tokenPrice).toFixed(2);
                    total += Number(tokenAmount);
                    this.print(blockchain.color, `|${blockchain.chain}|${accName}|${t['symbol']}|${t['balance']}|${tokenPrice}|${tokenAmount}`);
                });
            }
        });
        console.log(`------------------------------------------`);
        this.print('255', `Total Balance (BTC): ${(total/btcPrice).toFixed(8)}`);
        this.print('255', `Total Balance (USD): ${total.toFixed(2)}`);
        const cost = this.getCost();
        this.print('255', `Total Cost: ${cost.toFixed(2)}`);
        this.print('255', `Total Profit: ${(total - cost).toFixed(2)}`);        
    }
}