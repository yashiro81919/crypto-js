import { Helper } from '../helper';
import { BIP32Interface } from 'bip32';
import { BitcoinBase } from './bitcoin-base';

export class BitcoinBlake2B extends BitcoinBase {
    chain = 'Bitcoin Blake2B';
    token = 'BTCB2';
    purpose = '84';
    coin = '0';
    account = '0';
    change = '0';
    color = '226';

    unit = 'sat/vB';

    constructor(helper: Helper) {
        super(helper);
    }

    // Bitcoin is Sigwit address
    getAddress(child: BIP32Interface): string {
        return super.getSigwitAddress(child, 'bc');
    }

    getWIF(child: BIP32Interface): string {
        return child.toWIF();
    }

    async getAddrDetail(address: string): Promise<any> {
        const resp = await this.helper.api.get(`https://mempool.guide/api/address/${address}`);
        const balance = BigInt(resp.data['chain_stats']['funded_txo_sum']) - BigInt(resp.data['chain_stats']['spent_txo_sum']);
        const unBalance = BigInt(resp.data['mempool_stats']['funded_txo_sum']) - BigInt(resp.data['mempool_stats']['spent_txo_sum']);
        const isSpent = resp.data['chain_stats']['spent_txo_count'] > 0;
        const spentFlag = isSpent ? "✘" : "✔";

        return { balance: balance, unBalance: unBalance, spentFlag: spentFlag };
    }

    async getUtxos(address: string): Promise<any[]> {
        const resp = await this.helper.api.get(`https://mempool.guide/api/address/${address}/utxo`);
        const utxos : any[] = [];
        resp.data.forEach((utxo: any) => {
            utxos.push({ txid: utxo['txid'], vout: utxo['vout'], value: utxo['value'] });
        });

        return utxos;
    }

    async getFee(): Promise<number> {
        const resp = await this.helper.api.get(`https://mempool.guide/api/v1/fees/recommended`);
        return resp.data['fastestFee'];
    }    

    async sign(tx: any, keyMap: Map<string, string>): Promise<void> {
        super.signSigwit(tx, keyMap);
    }

    isLegacyAddress(address: string): boolean {
        return address.startsWith('1');
    }
}