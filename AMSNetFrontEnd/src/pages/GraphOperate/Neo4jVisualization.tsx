// === 最终替换文件: Neo4jVisualization.tsx ===

import React, { useRef, useEffect, useState } from 'react';
import { Card, Descriptions, Image, Typography } from 'antd';
// 【已修正】: 移除了无效的 'Id' 类型导入
import { Network, DataSet } from 'vis-network/standalone/esm/vis-network';
import 'vis-network/styles/vis-network.css';
import type { Node as VisNode, Edge as VisEdge, Options, Data } from 'vis-network/standalone/esm/vis-network';

const { Title } = Typography;

const TruncatedText: React.FC<{ text: any; maxWidth?: number }> = ({ text, maxWidth = 280 }) => {
  const stringText = String(text);
  return (
    <span
      title={stringText}
      style={{
        display: 'inline-block',
        maxWidth: maxWidth,
        whiteSpace: 'nowrap',
        overflow: 'hidden',
        textOverflow: 'ellipsis',
        verticalAlign: 'bottom',
      }}
    >
      {stringText}
    </span>
  );
};

// 原始数据接口
interface Node {
  name: string;
  properties: { [key: string]: any };
}

interface Relationship {
  name: string;
  properties: { [key: string]: any };
}

// 扩展 vis-network 的类型以包含我们自己的数据
interface CustomNode extends VisNode {
  name: string;
  properties: { [key: string]: any };
}

interface CustomEdge extends VisEdge {
  name: string;
  properties: { [key: string]: any };
}

interface Neo4jVisualizationProps {
  nodes?: Node[];
  relationships?: Relationship[];
}

const Neo4jVisualization: React.FC<Neo4jVisualizationProps> = ({ nodes = [], relationships = [] }) => {
  const cardRef = useRef<HTMLDivElement>(null);
  const networkRef = useRef<Network | null>(null);
  const [selectedNode, setSelectedNode] = useState<Node | null>(null);
  const [selectedLink, setSelectedLink] = useState<Relationship | null>(null);

  const dataSignature = JSON.stringify({ nodes, relationships });

  useEffect(() => {
    const excludedProperties = ['annotatedImage', 'ImgName'];

    if (cardRef.current) {
      const container = cardRef.current;
      const propertyToNodesMap: { [key: string]: Node[] } = {};
      const newNodes: Node[] = [];
      const newRelationships: Relationship[] = [];

      nodes.forEach(node => {
        Object.entries(node.properties).forEach(([key, value]) => {
          if (excludedProperties.includes(key) || value === null || value === undefined) return;
          const propertyValue = `${key}:${value}`;
          if (!propertyToNodesMap[propertyValue]) propertyToNodesMap[propertyValue] = [];
          propertyToNodesMap[propertyValue].push(node);
        });
      });

      Object.entries(propertyToNodesMap).forEach(([propertyValue, currentNodes]) => {
        const [key] = propertyValue.split(':');
        const newNode: Node = { name: propertyValue, properties: { belongTo: key } };
        if (!newNodes.find(n => n.name === newNode.name && n.properties.belongTo === newNode.properties.belongTo)) {
          newNodes.push(newNode);
        }
        currentNodes.forEach(node => {
          newRelationships.push({ name: key, properties: { fromNode: node.name, toNode: newNode.name } });
        });
      });

      const primaryNodeColor = { background: '#EBF5FB', border: '#85C1E9', highlight: { background: '#D6EAF8', border: '#3498DB' } };
      const propertyNodeColor = { background: '#E8F8F5', border: '#7DCEA0', highlight: { background: '#D4EFDF', border: '#2ECC71' } };

      const visNodes = new DataSet<CustomNode>([
        ...nodes.map(node => ({
          id: node.name, label: node.name, name: node.name, properties: node.properties,
          shape: 'ellipse', color: primaryNodeColor,
          font: { size: 16, color: '#34495E', face: 'Arial, sans-serif' },
          shadow: { enabled: true, color: 'rgba(0,0,0,0.1)', size: 5, x: 2, y: 2 },
        })),
        ...newNodes.map(node => ({
          id: `${node.name}-${node.properties.belongTo}`, label: node.name.split(':')[1], name: node.name, properties: node.properties,
          shape: 'box', color: propertyNodeColor,
          font: { size: 14, color: '#34495E', face: 'Arial, sans-serif' },
          shadow: { enabled: true, color: 'rgba(0,0,0,0.1)', size: 5, x: 2, y: 2 },
        })),
      ]);

      let edgeIdCounter = 0;
      const visEdges = new DataSet<CustomEdge>([
        ...relationships.map(rel => ({
          id: `edge-${edgeIdCounter++}`, from: rel.properties.fromNode, to: rel.properties.toNode,
          label: rel.name, name: rel.name, properties: rel.properties,
        })),
        ...newRelationships.map(rel => ({
          id: `edge-${edgeIdCounter++}`, from: rel.properties.fromNode, to: `${rel.properties.toNode}-${newNodes.find(n => n.name === rel.properties.toNode)?.properties.belongTo}`,
          label: rel.name, name: rel.name, properties: rel.properties,
        })),
      ]);

      const data: Data = { nodes: visNodes, edges: visEdges };
      const options: Options = {
        interaction: { hover: true, tooltipDelay: 200, dragNodes: true, dragView: true },
        physics: { enabled: false },
        nodes: { borderWidth: 2, size: 30, margin: { top: 10, right: 15, bottom: 10, left: 15 } },
        edges: {
          arrows: { to: { enabled: true, scaleFactor: 0.7 } },
          color: { color: '#BDC3C7', highlight: '#85C1E9', hover: '#85C1E9' },
          font: { align: 'middle', size: 12, color: '#7F8C8D' },
          smooth: { enabled: true, type: 'cubicBezier', forceDirection: 'vertical', roundness: 0.4 },
        },
      };

      const network = new Network(container, data, options);
      networkRef.current = network;

      network.on('click', (params) => {
        if (params.nodes.length > 0) {
          const nodeId = params.nodes[0];
          // 【已修正】: 将 .get() 的结果视为数组，并安全地获取第一个元素
          const nodeResults = visNodes.get(nodeId);
          if (Array.isArray(nodeResults) && nodeResults.length > 0) {
            const clickedNodeData = nodeResults[0];
            setSelectedNode({ name: clickedNodeData.name, properties: clickedNodeData.properties });
            setSelectedLink(null);
          }
        } else if (params.edges.length > 0) {
          const edgeId = params.edges[0];
          // 【已修正】: 对边(edge)也使用同样的安全处理方式
          const edgeResults = visEdges.get(edgeId);
          if (Array.isArray(edgeResults) && edgeResults.length > 0) {
            const clickedEdgeData = edgeResults[0];
            setSelectedLink({ name: clickedEdgeData.name, properties: clickedEdgeData.properties });
            setSelectedNode(null);
          }
        } else {
          setSelectedNode(null);
          setSelectedLink(null);
        }
      });

      return () => {
        if (networkRef.current) {
          networkRef.current.destroy();
          networkRef.current = null;
        }
      };
    }
  }, [dataSignature]);

  return (
    <div style={{ height: '100%', width: '100%', display: 'flex', overflow: 'hidden', background: '#F8F9F9' }}>
      <Card ref={cardRef} style={{ flexGrow: 1, height: '100%', border: 'none', background: 'transparent' }} bodyStyle={{ padding: 0, height: '100%', width: '100%' }} />
      <Card style={{ width: 450, minWidth: 400, height: '100%', overflowY: 'auto', border: 'none', borderLeft: '1px solid #EAECEE' }}>
        {selectedNode && (
          <>
            <Title level={4} style={{ padding: '16px 24px 0' }}>节点详情</Title>
            <Descriptions bordered column={1} style={{ margin: '0 24px 24px' }} size="small">
              <Descriptions.Item label="名称"><TruncatedText text={selectedNode.name} /></Descriptions.Item>
              {Object.entries(selectedNode.properties).map(([key, value]) => {
                if (key === 'annotatedImage' && value) return <Descriptions.Item key={key} label="标注图片"><Image src={value} width={100} /></Descriptions.Item>;
                if (key !== 'annotatedImage' && key !== 'ImgName') return <Descriptions.Item key={key} label={key}><TruncatedText text={value} /></Descriptions.Item>;
                return null;
              })}
            </Descriptions>
          </>
        )}
        {selectedLink && (
          <>
            <Title level={4} style={{ padding: '16px 24px 0' }}>关系详情</Title>
            <Descriptions bordered column={1} style={{ margin: '0 24px 24px' }} size="small">
              <Descriptions.Item label="类型"><TruncatedText text={selectedLink.name} /></Descriptions.Item>
              {Object.entries(selectedLink.properties).map(([key, value]) => (
                <Descriptions.Item key={key} label={key}><TruncatedText text={value} /></Descriptions.Item>
              ))}
            </Descriptions>
          </>
        )}
        {!selectedNode && !selectedLink && (
          <div style={{ textAlign: 'center', color: '#999', paddingTop: '45%', paddingLeft: 20, paddingRight: 20 }}>
            <Title level={5} style={{ color: '#B2BABB' }}>请选择一个节点或关系</Title>
            <p>点击图中的元素以在此处查看其详细信息。</p>
          </div>
        )}
      </Card>
    </div>
  );
};

export default Neo4jVisualization;
