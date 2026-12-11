/**
 * Bloom Filter 实现
 * 用于快速检测元素是否可能存在于集合中
 *
 * 特性：
 * - 空间效率高：使用位数组存储
 * - 时间效率高：O(k) 时间复杂度，k 为哈希函数数量
 * - 允许假阳性但不允许假阴性
 */
export class BloomFilter {
  private _bitArray: Uint8Array;
  private _size: number;
  private _hashCount: number;

  /**
   * 创建 Bloom Filter
   * @param expectedElements 预期元素数量
   * @param falsePositiveRate 期望的假阳性率 (0-1)
   */
  constructor(expectedElements: number, falsePositiveRate: number = 0.01) {
    // 计算需要的位数组大小
    // m = -n * ln(p) / (ln(2)^2)
    const bitSize = Math.ceil(
      (-expectedElements * Math.log(falsePositiveRate)) / (Math.LN2 * Math.LN2)
    );

    // 计算最优哈希函数数量
    // k = (m/n) * ln(2)
    const hashCount = Math.ceil((bitSize / expectedElements) * Math.LN2);

    this._size = bitSize;
    this._hashCount = Math.max(1, hashCount);
    this._bitArray = new Uint8Array(Math.ceil(bitSize / 8));
  }

  /**
   * 添加元素到过滤器
   * @param element 要添加的元素
   */
  add(element: string): void {
    for (let i = 0; i < this._hashCount; i++) {
      const position = this._hash(element, i);
      this._setBit(position);
    }
  }

  /**
   * 检查元素可能存在
   * @param element 要检查的元素
   * @returns true 表示可能存在，false 表示一定不存在
   */
  contains(element: string): boolean {
    for (let i = 0; i < this._hashCount; i++) {
      const position = this._hash(element, i);
      if (!this._getBit(position)) {
        return false;
      }
    }
    return true;
  }

  /**
   * 清空过滤器
   */
  clear(): void {
    this._bitArray.fill(0);
  }

  /**
   * 哈希函数（使用双重哈希模拟多个哈希函数）
   * @private
   */
  private _hash(element: string, index: number): number {
    // 使用 FNV-1a 哈希算法的变种
    let hash1 = 2166136261;
    let hash2 = 1442695048;

    for (let i = 0; i < element.length; i++) {
      const char = element.charCodeAt(i);
      hash1 = (hash1 ^ char) * 16777619;
      hash2 = (hash2 ^ char) * 2166136261;
    }

    // 组合两个哈希值
    const combinedHash = (hash1 + index * hash2) >>> 0;
    return combinedHash % this._size;
  }

  /**
   * 设置位
   * @private
   */
  private _setBit(position: number): void {
    const byteIndex = Math.floor(position / 8);
    const bitIndex = position % 8;
    this._bitArray[byteIndex] |= (1 << bitIndex);
  }

  /**
   * 获取位
   * @private
   */
  private _getBit(position: number): boolean {
    const byteIndex = Math.floor(position / 8);
    const bitIndex = position % 8;
    return (this._bitArray[byteIndex] & (1 << bitIndex)) !== 0;
  }

  /**
   * 获取统计信息
   */
  getStats() {
    let setBits = 0;
    for (let i = 0; i < this._bitArray.length; i++) {
      for (let j = 0; j < 8; j++) {
        if (this._bitArray[i] & (1 << j)) {
          setBits++;
        }
      }
    }

    const totalBits = this._bitArray.length * 8;
    const fillRatio = setBits / totalBits;

    // 估算当前假阳性率
    // p ≈ (1 - e^(-kn/m))^k
    const estimatedFalsePositiveRate = Math.pow(
      1 - Math.exp((-this._hashCount * setBits) / totalBits),
      this._hashCount
    );

    return {
      size: this._size,
      hashCount: this._hashCount,
      setBits,
      totalBits,
      fillRatio,
      estimatedFalsePositiveRate
    };
  }
}
